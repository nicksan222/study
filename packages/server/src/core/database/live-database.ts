import { QueryPromise, sql } from 'drizzle-orm';
import type { SQLiteAsyncDatabase } from 'drizzle-orm/sqlite-core';

import { Db } from './db.ts';
import type { databaseRelations } from './relations.ts';

export type LocalDatabase = SQLiteAsyncDatabase<
  'async',
  { changes: number },
  typeof databaseRelations
>;

/** An open library file behind the async Drizzle interface every driver serves. */
export interface SqliteHandle {
  readonly orm: LocalDatabase;
  close(): Promise<void>;
}

/** Nest selects one driver. Each open owns its own transactions and credentials. */
export abstract class SqliteStrategy {
  abstract open(path: string): Promise<SqliteHandle>;
}

/** Local SQLite never starts replication, including when inspecting a backup. */
export class LocalSqlite extends SqliteStrategy {
  open(path: string): Promise<SqliteHandle> {
    return Db.openAsync(path, 'library');
  }
}

type Work<T> = (tx: LiveTransaction) => T | Promise<T>;

export interface LiveTransaction {
  readonly orm: Omit<LocalDatabase, 'transaction'>;
  transaction<T>(work: Work<T>): Promise<T>;
}

/** Serialize whole operations so a backup, pull or shutdown cannot split a transaction. */
export class LiveDatabase {
  private idle = Promise.resolve();
  private closing?: Promise<void>;

  private constructor(
    readonly path: string,
    private readonly replica: SqliteHandle
  ) {}

  static async open(path: string, driver: SqliteStrategy): Promise<LiveDatabase> {
    return new LiveDatabase(path, await driver.open(path));
  }

  /** Writes a compact, self-contained copy of the committed library; fails past `maximumBytes`. */
  async copy(path: string, maximumBytes: number): Promise<void> {
    await this.exclusive(async (orm) => {
      const pages = await orm.get<{ bytes: number | bigint }>(
        sql`SELECT page_count * page_size AS bytes FROM pragma_page_count(), pragma_page_size()`
      );

      if (Number(pages?.bytes ?? 0) > maximumBytes)
        throw new RangeError('Snapshot exceeds size bound');

      await Bun.file(path)
        .delete()
        .catch(() => {});
      await orm.run(sql`VACUUM INTO ${path}`);

      if (Bun.file(path).size > maximumBytes) {
        await Bun.file(path).delete();

        throw new RangeError('Snapshot exceeds size bound');
      }
    });
  }

  exclusive<T>(work: (orm: LocalDatabase) => Promise<T>): Promise<T> {
    if (this.closing) return Promise.reject(new Error('Database has closed'));

    const result = this.idle.then(() => work(this.replica.orm));

    this.idle = result.then(
      () => {},
      () => {}
    );

    return result;
  }

  transaction<T>(work: Work<T>): Promise<T> {
    return this.exclusive((orm) =>
      orm.transaction((tx) => inTransaction(tx, work), { behavior: 'immediate' })
    );
  }

  close(): Promise<void> {
    return (this.closing ??= this.idle.then(() => this.replica.close()));
  }
}

// The SQLite driver owns the outer transaction. A nested savepoint shares its
// parent's handle, so its capability must also expire on release or rollback.
export async function inTransaction<T>(orm: LocalDatabase, work: Work<T>): Promise<T> {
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
