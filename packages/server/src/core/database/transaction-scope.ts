import { QueryPromise } from 'drizzle-orm';

import type { LibraryDatabase } from './engines/database-engine.ts';

type Work<T> = (tx: LiveTransaction) => T | Promise<T>;

export interface LiveTransaction {
  readonly orm: Omit<LibraryDatabase, 'transaction'>;
  transaction<T>(work: Work<T>): Promise<T>;
}

// The SQLite driver owns the outer transaction. A nested savepoint shares its
// parent's handle, so its capability must also expire on release or rollback.
export async function inTransaction<T>(orm: LibraryDatabase, work: Work<T>): Promise<T> {
  let active = true;
  let childActive = false;
  const pending = new Set<Promise<unknown>>();
  const track = (operation: Promise<unknown>) => {
    pending.add(operation);
    const settled = () => pending.delete(operation);

    operation.then(settled, settled);
  };
  const assertAvailable = () => {
    if (!active) throw new Error('transaction scope has ended');

    if (childActive) throw new Error('transaction has an active nested scope');
  };
  const guarded = guard(orm, assertAvailable, track);

  try {
    const result = await work({
      get orm() {
        assertAvailable();

        return guarded;
      },
      transaction: (nested) => {
        assertAvailable();

        // Savepoints are a stack on the same connection. Prevent other work on
        // this scope from entering a child's savepoint before it settles.
        childActive = true;
        const operation = orm
          .transaction((tx) => inTransaction(tx, nested))
          .finally(() => {
            childActive = false;
          });

        track(operation);

        return operation;
      }
    });

    if (pending.size) throw new Error('Transaction callback left unfinished database operations');

    return result;
  } finally {
    active = false;

    if (pending.size) await Promise.allSettled(pending);
  }
}

// Plain rows outlive their query; method-bearing objects retain execution authority.
function isQueryResult(value: object): boolean {
  if (Array.isArray(value) || ArrayBuffer.isView(value)) return true;

  const prototype = Object.getPrototypeOf(value);

  if (prototype !== Object.prototype && prototype !== null) return false;

  return Object.values(value).every((member) => typeof member !== 'function');
}

/** Wraps every builder reachable from `value` so it checks `assertAvailable` and reports its statement. */
function guard<T extends object>(
  value: T,
  assertAvailable: () => void,
  track: (operation: Promise<unknown>) => void
): T {
  const wrapped = new WeakMap<object, object>();
  const wrap = (item: unknown, queryNamespace = false): unknown => {
    if ((typeof item !== 'object' || item === null) && typeof item !== 'function') return item;

    if (item instanceof Promise) {
      track(item);

      return item;
    }

    if (!queryNamespace && isQueryResult(item)) return item;

    const object = item as object;
    const existing = wrapped.get(object);

    if (existing) return existing;

    const proxy = new Proxy(object, {
      get(target, key) {
        assertAvailable();

        if (key === 'transaction') throw new TypeError('Use the database transaction capability');

        const member = Reflect.get(target, key, target);

        if (typeof member === 'function')
          return (...args: unknown[]) => {
            assertAvailable();

            if (key === 'then' && member === QueryPromise.prototype.then) {
              // Track the statement before attaching the await resolver or other continuation.
              const statement = (target as QueryPromise<unknown>).execute();

              track(statement);

              return Reflect.apply(statement.then, statement, args);
            }

            return wrap(Reflect.apply(member, target, args));
          };

        // The relational query namespace is a plain object containing live builders.
        return wrap(member, key === 'query');
      }
    });

    wrapped.set(object, proxy);

    return proxy;
  };

  return wrap(value) as T;
}
