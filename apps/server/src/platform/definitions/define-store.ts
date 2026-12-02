/** @file Defines typed SQLite stores, transactions and the publication commit guard. */

import { StudyError } from '@study/contracts';
import type { WorkflowEvent } from '@study/contracts';
import type { DependencyScope } from '@study/contracts';
import type { Db, DbTransaction } from '@study/db';
import type { Clock } from 'effect';
import { Cause, Context, Effect, Exit, Option, Schema } from 'effect';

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

type Decoder = Schema.ConstraintDecoder<unknown>;

type Definition<I extends Decoder, O extends Decoder> = {
  input: I;
  output: O;
  run: (input: I['Type']) => O['Type'];
};

type AnyDefinition = {
  input: Decoder;
  output: Decoder;
  run: (input: never) => unknown;
};

type Definitions = Record<string, AnyDefinition>;

const bindStore = Symbol('bindStore');

const readStore = Symbol('readStore');

const queryBrand: unique symbol = Symbol('storeQuery');

const mutationBrand: unique symbol = Symbol('storeMutation');

type QueryDefinition = AnyDefinition & {
  readonly [queryBrand]: true;
  readonly role: 'required' | 'optional' | 'collection';
};

type MutationDefinition = AnyDefinition & {
  readonly [mutationBrand]: true;
  readonly changes: readonly [DependencyScope, ...DependencyScope[]];
};

type SyncMethods<D extends Definitions> = {
  [K in keyof D]: D[K] extends { input: infer I extends Decoder; output: infer O extends Decoder }
    ? (input: I['Type']) => O['Type']
    : never;
};

type EffectMethods<D extends Definitions> = {
  [K in keyof D]: D[K] extends { input: infer I extends Decoder; output: infer O extends Decoder }
    ? (input: I['Type']) => Effect.Effect<O['Type'], StudyError>
    : never;
};

export function storeQuery<I extends Decoder, O extends Decoder>(
  definition: Omit<Definition<I, O>, 'run'> &
    (
      | {
          role: 'required';
          run: (input: I['Type']) => O['Type'] | null | undefined;
        }
      | {
          role: 'optional' | 'collection';
          run: (input: I['Type']) => O['Type'];
        }
    )
) {
  return { ...definition, [queryBrand]: true as const };
}

export function storeMutation<I extends Decoder, O extends Decoder>(
  definition: Definition<I, O> & { changes: readonly [DependencyScope, ...DependencyScope[]] }
) {
  return { ...definition, [mutationBrand]: true as const };
}

const identifier = /^[a-z][a-zA-Z0-9]*$/;

const queryRoles: ReadonlySet<unknown> = new Set(['required', 'optional', 'collection']);

/** Every operation is a well-formed descriptor branded by its own helper, never the other. */
function assertDescriptors(
  operations: Record<string, Partial<AnyDefinition> & Record<symbol, unknown>>,
  [brand, other]: readonly [symbol, symbol],
  requirement: string
) {
  for (const [name, operation] of Object.entries(operations)) {
    if (
      !identifier.test(name) ||
      !Schema.isSchema(operation?.input) ||
      !Schema.isSchema(operation.output) ||
      typeof operation.run !== 'function'
    )
      throw new TypeError(`Invalid store operation ${name}`);

    if (operation[brand] !== true || other in operation) throw new TypeError(requirement);
  }
}

function validate({
  queries,
  mutations
}: {
  queries: Record<string, QueryDefinition>;
  mutations: Record<string, MutationDefinition>;
}) {
  assertDescriptors(
    mutations,
    [mutationBrand, queryBrand],
    'Mutations require storeMutation descriptors'
  );
  assertDescriptors(queries, [queryBrand, mutationBrand], 'Queries require storeQuery descriptors');

  for (const [name, { role }] of Object.entries(queries)) {
    if (Object.hasOwn(mutations, name)) throw new TypeError(`Duplicate operation ${name}`);

    if (!queryRoles.has(role)) throw new TypeError(`Invalid query role ${role}`);
  }
}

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

function execute(definition: AnyDefinition, input: unknown) {
  const decoded = decodeStoreInput(definition.input, input);

  return Schema.decodeUnknownSync(definition.output)(synchronous(definition.run(decoded as never)));
}

export function defineStore<
  Q extends Record<string, QueryDefinition>,
  M extends Record<string, MutationDefinition>
>(definition: {
  name: string;
  entity: { singular: string; plural: string };
  make: (resources: StoreResources) => { queries: Q; mutations: M };
}) {
  if (
    !definition.name.trim() ||
    !identifier.test(definition.entity.singular) ||
    !identifier.test(definition.entity.plural) ||
    definition.entity.singular === definition.entity.plural
  )
    throw new TypeError('Invalid store descriptor');

  const implementations = new WeakMap<
    ServerContext | ServerTransactionContext,
    { queries: Q; mutations: M }
  >();

  function operations(context: ServerContext | ServerTransactionContext) {
    const existing = implementations.get(context);

    if (existing) return existing;

    const bound = definition.make({
      db: context.db,
      clock: context.clock,
      timestampClock: context.timestampClock
    });

    synchronous(bound);

    if (!bound || !bound.queries || !bound.mutations)
      throw new TypeError('Store construction must return queries and mutations');

    validate(bound);

    implementations.set(context, bound);

    return bound;
  }

  function runQuery(operation: QueryDefinition, input: unknown) {
    const role = operation.role;
    const decoded = decodeStoreInput(operation.input, input);

    if (role === 'collection') assertCollectionLimit(decoded);

    const result = synchronous(operation.run(decoded as never));

    if (role === 'required' && result == null)
      throw new StudyError('not_found', `${definition.entity.singular} not found`);

    if (role === 'collection') assertCollectionResult(result, (decoded as { limit: number }).limit);

    if (role === 'optional' && !Option.isOption(result))
      throw new TypeError('Optional queries must return Option');

    return Schema.decodeUnknownSync(operation.output)(result);
  }

  function make(context: ServerContext): EffectMethods<Q> {
    return Object.fromEntries(
      Object.entries(operations(context).queries).map(([name, operation]) => [
        name,
        (input: unknown) =>
          observeOperation(
            `${definition.name}.${name}`,
            Effect.try({ try: () => runQuery(operation, input), catch: normalizeError })
          )
      ])
    ) as EffectMethods<Q>;
  }

  function bind(
    context: ServerContext | ServerTransactionContext,
    active: () => boolean,
    instrument: <A>(name: string, run: () => A) => A
  ): SyncMethods<Q & M> {
    const bound = operations(context);

    return Object.fromEntries(
      Object.entries({ ...bound.queries, ...bound.mutations }).map(([name, operation]) => [
        name,
        (input: never) => {
          if (!active()) throw new Error('Transaction is no longer active');

          return instrument(`${definition.name}.${name}`, () =>
            name in bound.queries
              ? runQuery(bound.queries[name]!, input)
              : context.transaction(bound.mutations[name]!.changes, () => execute(operation, input))
          );
        }
      ])
    ) as SyncMethods<Q & M>;
  }

  return { [readStore]: make, [bindStore]: bind };
}

type StoreDefinition = {
  [bindStore]: (
    context: ServerContext | ServerTransactionContext,
    active: () => boolean,
    instrument: <A>(name: string, run: () => A) => A
  ) => object;
};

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

export type Transaction = {
  store<S extends StoreDefinition>(store: S): ReturnType<S[typeof bindStore]>;
  emit(event: WorkflowEvent): void;
  assertPublication(guard: PublicationGuard['Service']): void;
  transaction<T>(work: (tx: Transaction) => T & SyncResult<T>): T;
};

export function useStore<S extends { [readStore]: (context: ServerContext) => object }>(
  store: S
): Effect.Effect<ReturnType<S[typeof readStore]>, StudyError, Database> {
  return Database.use(({ store: context }) =>
    Effect.try({
      try: () => store[readStore](context) as ReturnType<S[typeof readStore]>,
      catch: normalizeError
    })
  );
}

function runTransaction<T>(
  context: ServerContext | ServerTransactionContext,
  effectContext: Context.Context<never>,
  work: (tx: Transaction) => T,
  guard?: PublicationGuard['Service']
): T {
  return context.transaction([], (transactionContext) => {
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
      const store = live(
        <S extends StoreDefinition>(definition: S) =>
          definition[bindStore](
            transactionContext,
            () => active,
            (name, run) => observeSyncOperation(effectContext, name, run)
          ) as ReturnType<S[typeof bindStore]>
      );
      const emit = live((event: WorkflowEvent) =>
        emitEvent(transactionContext, event, transactionContext.clock.currentTimeMillisUnsafe())
      );
      const assertPublication = live((publication: PublicationGuard['Service']) =>
        publication.assert(transactionContext)
      );
      const nested = live(<A>(callback: (tx: Transaction) => A & SyncResult<A>) =>
        runTransaction(transactionContext, effectContext, callback, guard)
      );
      const view = { store, emit, assertPublication, transaction: nested };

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

type StoreMethods<S extends StoreDefinition> = ReturnType<S[typeof bindStore]>;

/** Expose one store operation unchanged as a service operation over its own transaction. */
export function storeOperation<S extends StoreDefinition, K extends keyof StoreMethods<S>>(
  store: S,
  operation: K
): StoreMethods<S>[K] extends (input: infer I) => infer O
  ? (input: I) => Effect.Effect<O, StudyError, Database>
  : never {
  return atomic((tx, input: unknown) =>
    (tx.store(store)[operation] as (input: unknown) => unknown)(input)
  ) as never;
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

function assertCollectionLimit(decoded: unknown) {
  if (
    !decoded ||
    typeof decoded !== 'object' ||
    !('limit' in decoded) ||
    typeof decoded.limit !== 'number' ||
    !Number.isSafeInteger(decoded.limit) ||
    decoded.limit < 1 ||
    decoded.limit > 1000
  )
    throw new TypeError('Collection queries require a bounded limit');
}

function assertCollectionResult(result: unknown, limit: number) {
  const items = Array.isArray(result)
    ? result
    : result !== null &&
        typeof result === 'object' &&
        'items' in result &&
        ('next' in result || 'nextCursor' in result)
      ? result.items
      : undefined;

  if (!Array.isArray(items))
    throw new TypeError('Collection queries must return an array or a page');

  if (items.length > limit) throw new TypeError('Collection result exceeds its requested limit');
}

function decodeStoreInput<S extends Decoder>(schema: S, input: unknown): S['Type'] {
  try {
    return Schema.decodeUnknownSync(schema)(input);
  } catch (cause) {
    if (Schema.isSchemaError(cause))
      throw new StudyError('invalid_input', 'Invalid operation input', { cause });

    throw cause;
  }
}
