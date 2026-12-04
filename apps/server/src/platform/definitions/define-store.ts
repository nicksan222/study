/** @file Defines typed SQLite stores, transactions and the publication commit guard. */

import type { StudyError } from '@study/contracts';
import type { WorkflowEvent } from '@study/contracts';
import type { DependencyScope } from '@study/contracts';
import type { Db, DbTransaction } from '@study/db';
import type { Clock } from 'effect';
import { Cause, Context, Effect, Exit, Option } from 'effect';

import type { ServerContext, ServerTransactionContext } from '#server/platform/database/context';
import { Database } from '#server/platform/database/database';
import { normalizeError } from '#server/platform/errors/classify-error';
import { observeOperation, observeSyncOperation } from '#server/platform/observability/index';
import { emitEvent } from '#server/platform/workflows/events';
import { PublicationGuard } from '#server/platform/workflows/publication';

export type StoreResources = {
  readonly db: Db | DbTransaction;
  /** Operational time for eligibility, scheduling, and deadlines. */
  readonly clock: Clock.Clock;
  /** Persisted presentation timestamps; defaults to the operational clock. */
  readonly timestampClock: Clock.Clock;
};

function synchronous(value: unknown): unknown {
  if (
    Effect.isEffect(value) ||
    (value !== null &&
      (typeof value === 'object' || typeof value === 'function') &&
      typeof (value as { then?: unknown }).then === 'function')
  )
    throw new TypeError('Store operations and transaction callbacks must be synchronous');

  return value;
}

/** Synchronous row access built once per transaction from its resources. */
export type StoreRows = Record<string, (...args: never[]) => unknown>;

/** A `make*` factory binding row access to one transaction's resources. */
type MakeRows = (resources: StoreResources) => StoreRows;

type Merged<F extends readonly MakeRows[]> = F extends readonly [
  infer Head extends MakeRows,
  ...infer Tail extends readonly MakeRows[]
]
  ? ReturnType<Head> & Merged<Tail>
  : unknown;

/** A feature's row access and the live-query scope its writes refresh. */
export type Store<R extends StoreRows> = {
  readonly scope: DependencyScope;
  readonly make: (resources: StoreResources) => R;
};

/** The row access a store's operations receive inside their transaction. */
export type BoundStore<S> = S extends Store<infer R> ? R : never;

/** Group a feature's row access under the live-query scope its writes refresh. */
export function defineStore<const F extends readonly MakeRows[]>(
  scope: DependencyScope,
  ...make: F
): Store<Merged<F> & StoreRows> {
  return {
    scope,
    make: (resources) => {
      const rows: StoreRows = {};

      for (const part of make)
        for (const [name, method] of Object.entries(part(resources))) {
          if (Object.hasOwn(rows, name)) throw new TypeError(`Duplicate store row ${name}`);

          rows[name] = method;
        }

      return rows as Merged<F> & StoreRows;
    }
  };
}

export type SyncResult<T> = T extends
  | PromiseLike<unknown>
  | Effect.Effect<unknown, unknown, unknown>
  ? never
  : T;

const transactionDatabases = new WeakMap<Transaction, DbTransaction>();

export function transactionDatabase(tx: Transaction): DbTransaction {
  const database = transactionDatabases.get(tx);

  if (!database) throw new Error('Transaction is no longer active');

  return database;
}

type Changes = readonly [DependencyScope, ...DependencyScope[]];

type Defaulted = 'eventId' | 'causationId' | 'depth';

/** A workflow event whose envelope may omit a fresh id, a null causation and depth zero. */
export type EventInput = WorkflowEvent extends infer E
  ? E extends WorkflowEvent
    ? Omit<E, Defaulted> & Partial<Pick<E, Defaulted>>
    : never
  : never;

export type Transaction = {
  readonly db: DbTransaction;
  /** Operational time for eligibility, scheduling, and deadlines. */
  readonly clock: Clock.Clock;
  /** Persisted presentation timestamps; defaults to the operational clock. */
  readonly timestampClock: Clock.Clock;
  /** A store's rows inside this transaction; writes through them refresh the store's scope. */
  store<R extends StoreRows>(store: Store<R>): R;
  /** Publish `event` with the commit; the envelope defaults to a fresh root event. */
  emit(event: EventInput): void;
  assertPublication(guard: PublicationGuard['Service']): void;
  transaction<T>(work: (tx: Transaction) => T & SyncResult<T>): T;
  /** Run `work` in a nested transaction whose committed row changes refresh `changes`. */
  changing<T>(changes: Changes, work: (tx: Transaction) => T & SyncResult<T>): T;
};

/** Bind rows to `tx`; each call runs in a savepoint that refreshes the store's scope on change. */
function bindRows(
  store: Store<StoreRows>,
  tx: Transaction,
  active: () => boolean,
  instrument: <A>(name: string, run: () => A) => A
) {
  const rows = store.make(tx);

  return Object.fromEntries(
    Object.entries(rows).map(([name, method]) => [
      name,
      (...args: never[]) => {
        if (!active()) throw new Error('Transaction is no longer active');

        return instrument(`store.${store.scope}.${name}`, () =>
          tx.changing([store.scope], () => synchronous(method(...args)) as never)
        );
      }
    ])
  );
}

function runTransaction<T>(
  context: ServerContext | ServerTransactionContext,
  effectContext: Context.Context<never>,
  work: (tx: Transaction) => T,
  guard?: PublicationGuard['Service'],
  changes: readonly DependencyScope[] = []
): T {
  return context.transaction(changes, (transactionContext) => {
    if (Object.prototype.toString.call(work) === '[object AsyncFunction]')
      throw new TypeError('Transaction callbacks must be synchronous');

    guard?.assert(transactionContext);

    let active = true;
    const live =
      <A extends unknown[], R>(member: (...args: A) => R) =>
      (...args: A) => {
        if (!active) throw new Error('Transaction is no longer active');

        return member(...args);
      };

    try {
      const store = live((definition: Store<StoreRows>) =>
        bindRows(
          definition,
          view,
          () => active,
          (name, run) => observeSyncOperation(effectContext, name, run)
        )
      ) as Transaction['store'];
      const emit = live((event: EventInput) =>
        emitEvent(
          transactionContext,
          { eventId: crypto.randomUUID(), causationId: null, depth: 0, ...event } as WorkflowEvent,
          transactionContext.clock.currentTimeMillisUnsafe()
        )
      );
      const assertPublication = live((publication: PublicationGuard['Service']) =>
        publication.assert(transactionContext)
      );
      const nested = live(<A>(callback: (tx: Transaction) => A & SyncResult<A>) =>
        runTransaction(transactionContext, effectContext, callback, guard)
      );
      const changing = live(
        <A>(scopes: Changes, callback: (tx: Transaction) => A & SyncResult<A>) =>
          runTransaction(transactionContext, effectContext, callback, guard, scopes)
      );
      const view: Transaction = {
        db: transactionContext.db,
        clock: transactionContext.clock,
        timestampClock: transactionContext.timestampClock,
        store,
        emit,
        assertPublication,
        transaction: nested,
        changing
      };

      transactionDatabases.set(view, transactionContext.db);
      const value = work(view);

      synchronous(value);

      return value;
    } finally {
      active = false;
    }
  });
}

function transactionEffect<T>(
  work: (tx: Transaction) => T,
  guard?: PublicationGuard['Service']
): Effect.Effect<T, StudyError, Database> {
  return observeOperation(
    'store.transaction',
    Database.use(({ store: context }) =>
      Effect.withFiber((fiber) =>
        Effect.try({
          try: () => runTransaction<T>(context, fiber.context, work, guard),
          catch: normalizeError
        })
      )
    )
  );
}

/**
 * Run one synchronous transaction with the database and active publication guard of an
 * already captured fiber context. It returns the value or throws a `StudyError`.
 */
export function transactionWith<T>(
  effectContext: Context.Context<never>,
  work: (tx: Transaction) => T & SyncResult<T>
): T {
  const guard = Context.getOrUndefined(effectContext, PublicationGuard);
  // oxlint-disable-next-line study/effect-runtime-boundary -- Async bodies run one synchronous transaction under the captured caller context.
  const exit = Effect.runSyncExitWith(effectContext as Context.Context<Database>)(
    transactionEffect<T>(work, guard)
  );

  if (Exit.isSuccess(exit)) return exit.value;

  throw Cause.squash(exit.cause);
}

export function transaction<T>(
  work: (tx: Transaction) => T & SyncResult<T>
): Effect.Effect<T, StudyError, Database> {
  return Effect.serviceOption(PublicationGuard).pipe(
    Effect.flatMap((guard) => transactionEffect<T>(work, Option.getOrUndefined(guard)))
  );
}

/**
 * Declare a service operation as plain synchronous code over one transaction. The body reads
 * and writes through `tx`, throws to reject, and returns its result; nothing is yielded.
 */
export function atomic<A extends unknown[], T>(
  work: (tx: Transaction, ...args: A) => T & SyncResult<T>
): (...args: A) => Effect.Effect<T, StudyError, Database> {
  return (...args) => transaction<T>((tx) => work(tx, ...args));
}

type Row<R extends StoreRows, K extends keyof R> = R[K] extends (...args: infer A) => infer O
  ? { readonly args: A; readonly result: O }
  : never;

/** Expose store rows unchanged as service operations, each in its own transaction. */
export function storeOperations<R extends StoreRows, const K extends keyof R & string>(
  store: Store<R>,
  ...rows: readonly K[]
): {
  readonly [P in K]: (
    ...args: Row<R, P>['args']
  ) => Effect.Effect<Row<R, P>['result'], StudyError, Database>;
} {
  return Object.fromEntries(
    rows.map((row) => [
      row,
      storeTransaction(store, (bound: R, ...args: never[]) => bound[row](...args))
    ])
  ) as never;
}

/**
 * Expose store rows as transaction participants under service-level names, for other features
 * to call inside a transaction they own: `{ pageInTransaction: 'page' }`.
 */
export function storeParticipants<
  R extends StoreRows,
  const M extends Readonly<Record<string, keyof R & string>>
>(
  store: Store<R>,
  rows: M
): {
  readonly [P in keyof M]: (
    tx: Transaction,
    ...args: Row<R, M[P]>['args']
  ) => Row<R, M[P]>['result'];
} {
  return Object.fromEntries(
    Object.entries(rows).map(([name, row]) => [
      name,
      (tx: Transaction, ...args: never[]) => tx.store(store)[row](...args)
    ])
  ) as never;
}

/**
 * Run `work` over a store bound to one transaction. Committed row changes refresh live
 * queries on the store's scope; a call that changes nothing refreshes nothing.
 */
export function storeTransaction<R extends StoreRows, A extends unknown[], T>(
  store: Store<R>,
  work: (rows: R, ...args: A) => T
): (...args: A) => Effect.Effect<T, StudyError, Database> {
  return (...args) =>
    transaction<T>((tx) => work(tx.store(store) as R, ...args) as T & SyncResult<T>);
}

/**
 * Declare a publishing operation as plain synchronous code over one transaction that first
 * asserts the current activity owner, so only the execution holding publication commits.
 */
export function publicationAtomic<A extends unknown[], T>(
  work: (tx: Transaction, ...args: A) => T & SyncResult<T>
): (...args: A) => Effect.Effect<T, StudyError, Database | PublicationGuard> {
  return (...args) =>
    PublicationGuard.use((guard) => transactionEffect<T>((tx) => work(tx, ...args), guard));
}
