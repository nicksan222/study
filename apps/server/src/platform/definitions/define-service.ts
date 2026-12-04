/** @file Constructs an instrumented Effect service from dependency-aware operations. */

import type { StudyError } from '@study/contracts';
import { Context, Effect, Layer } from 'effect';

import { Database } from '#server/platform/database/database';
import { asyncContext, bindUses } from '#server/platform/definitions/async-bridge';
import type {
  AsyncContext,
  Binding,
  Uses,
  UsesError,
  UsesServices
} from '#server/platform/definitions/async-bridge';
import { storeTransaction } from '#server/platform/definitions/define-store';
import type { Store, StoreRows, Transaction } from '#server/platform/definitions/define-store';
import { normalizeError } from '#server/platform/errors/classify-error';
import { observeOperation } from '#server/platform/observability/index';

type Steps = Generator<Effect.Effect<any, any, any>, unknown, never>;

type Operation = (...args: never[]) => Effect.Effect<unknown, unknown, unknown> | Steps;

type Wrapped<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => Effect.Effect<infer V, infer E, infer R>
    ? (...args: A) => Effect.Effect<V, E | StudyError, Exclude<R, Database>>
    : T[K] extends (...args: infer A) => Generator<infer Y, infer V, never>
      ? (
          ...args: A
        ) => Effect.Effect<
          V,
          ([Y] extends [never] ? never : Effect.Error<Y>) | StudyError,
          [Y] extends [never] ? never : Exclude<Effect.Services<Y>, Database>
        >
      : never;
};

/** Synchronous operations over a store; each call runs in its own transaction. */
type StoreOperations<R extends StoreRows> = Record<string, (store: R, ...args: never[]) => unknown>;

type OverStore<T> = {
  [K in keyof T]: T[K] extends (store: never, ...args: infer A) => infer O
    ? (...args: A) => Effect.Effect<O, StudyError, Database>
    : never;
};

/** Store operations shared with a caller's transaction, bound to the store inside it. */
type InTransaction<T> = {
  [K in keyof T]: T[K] extends (store: never, ...args: infer A) => infer O
    ? (tx: Transaction, ...args: A) => O
    : never;
};

/**
 * Run one operation behind the service boundary. Operations may be plain generators that call
 * throwing code directly: anything thrown, at any step, becomes a typed `StudyError` failure.
 */
function runOperation(handler: Operation, args: never[]) {
  return Effect.suspend(() => {
    const result = handler(...args);

    return Effect.isEffect(result) ? result : Effect.gen(() => result);
  }).pipe(Effect.catchDefect((defect) => Effect.fail(normalizeError(defect))));
}

/** Construct a native Effect service from its dependencies and instrument its operations. */
export function defineService<
  const Name extends string,
  T extends Record<string, Operation>,
  Y extends Effect.Effect<any, any, any>,
  P extends Record<string, (...args: never[]) => unknown> = Record<never, never>
>(
  name: Name,
  make: () => Generator<Y, T, never>,
  transactionParticipants?: P
): ReturnType<typeof serviceDefinition<Name, T, Effect.Error<Y>, Effect.Services<Y>, P>>;

/**
 * Construct a service from plain synchronous operations over one store. Each call runs in
 * its own transaction; anything thrown fails the call and rolls the transaction back.
 * `transactionParticipants` run over the store inside a caller-owned transaction instead.
 */
export function defineService<
  const Name extends string,
  R extends StoreRows,
  T extends StoreOperations<R>,
  P extends StoreOperations<R> = Record<never, never>
>(
  name: Name,
  store: Store<R>,
  operations: T,
  transactionParticipants?: P
): ReturnType<typeof serviceDefinition<Name, OverStore<T>, never, never, InTransaction<P>>>;

/**
 * Declare operations that wait as plain async code. `waiting` turns an async body into an
 * operation; the body receives the named dependencies with Promise-returning methods.
 */
export function defineService<
  const Name extends string,
  D extends Uses,
  T extends Record<string, Operation>,
  P extends Record<string, (...args: never[]) => unknown> = Record<never, never>
>(
  name: Name,
  uses: D,
  make: (waiting: Waiting<D>) => T,
  transactionParticipants?: P
): ReturnType<typeof serviceDefinition<Name, T, UsesError<D>, UsesServices<D>, P>>;

/** Construct a native Effect service from operations that need no construction step. */
export function defineService<
  const Name extends string,
  T extends Record<string, Operation>,
  P extends Record<string, (...args: never[]) => unknown> = Record<never, never>
>(
  name: Name,
  operations: T,
  transactionParticipants?: P
): ReturnType<typeof serviceDefinition<Name, T, never, never, P>>;

export function defineService(
  name: string,
  make:
    | (() => Generator<Effect.Effect<any, any, any>, Record<string, Operation>, never>)
    | Uses
    | Record<string, Operation>
    | Store<StoreRows>,
  ...rest: readonly unknown[]
) {
  if (typeof make === 'function')
    return serviceDefinition(name, Effect.gen(make), rest[0] as Participants);

  if (isStore(make)) {
    const store = make;
    const operations = rest[0] as StoreOperations<StoreRows>;

    return serviceDefinition(
      name,
      Effect.succeed(
        Object.fromEntries(
          Object.entries(operations).map(([operation, work]) => [
            operation,
            storeTransaction(store, work)
          ])
        )
      ),
      inTransaction(store, rest[1] as StoreOperations<StoreRows> | undefined)
    );
  }

  if (typeof rest[0] !== 'function')
    return serviceDefinition(
      name,
      Effect.succeed(make as Record<string, Operation>),
      rest[0] as Participants
    );

  const operations = rest[0] as (waiting: Waiting<Uses>) => Record<string, Operation>;

  return serviceDefinition(
    name,
    Effect.map(waitingFor(make as Uses), operations),
    rest[1] as Participants
  );
}

/**
 * Resolve named dependencies once and return the `waiting` factory for plain async
 * operations, for services whose construction itself still acquires resources. `perCall`
 * entries resolve for every operation call, in the caller's context.
 */
export function waitingFor<D extends Uses>(
  uses: D
): Effect.Effect<Waiting<D>, UsesError<D>, UsesServices<D>> {
  return Effect.map(bindUses(uses), (bound) => waiting<D>(bound));
}

/** The `waiting` factory over dependencies already bound to their owner. */
export function waiting<D extends Uses>(bound: Binding<D>): Waiting<D> {
  return (work) =>
    (...args) =>
      bound((invocation, dependencies) => work(asyncContext<D>(invocation, dependencies), ...args));
}

/**
 * A standalone operation outside any service: `uses` resolves for each call in the caller's
 * context, then `work` runs as plain async code with those dependencies.
 */
export function asyncOperation<D extends Uses, A extends unknown[], T>(
  uses: D,
  work: (context: AsyncContext<D>, ...args: A) => Promise<T>
): (...args: A) => Effect.Effect<T, UsesError<D> | StudyError, UsesServices<D>> {
  const operation = Effect.map(waitingFor(uses), (bound) => bound(work));

  return (...args) => Effect.flatMap(operation, (run) => run(...args));
}

type Participants = Record<string, (...args: never[]) => unknown> | undefined;

function isStore(value: object): value is Store<StoreRows> {
  return 'scope' in value && 'make' in value && typeof value.make === 'function';
}

function inTransaction(store: Store<StoreRows>, participants: StoreOperations<StoreRows> = {}) {
  return Object.fromEntries(
    Object.entries(participants).map(([name, work]) => [
      name,
      (tx: Transaction, ...args: never[]) => work(tx.store(store) as StoreRows, ...args)
    ])
  );
}

/** Turn an async body into a service operation run under the calling fiber. */
export type Waiting<D extends Uses> = <A extends unknown[], T>(
  work: (context: AsyncContext<D>, ...args: A) => Promise<T>
) => (...args: A) => Effect.Effect<T, StudyError>;

function serviceDefinition<
  const Name extends string,
  T extends Record<string, Operation>,
  E,
  R,
  P extends Record<string, (...args: never[]) => unknown> = Record<never, never>
>(name: Name, make: Effect.Effect<T, E, R>, transactionParticipants?: P) {
  const key = Context.Service<Context.ServiceClass.Shape<Name, Wrapped<T>>>()(name, {
    make: Effect.all([make, Database]).pipe(
      Effect.map(([operations, database]) => {
        const wrapped = Object.fromEntries(
          Object.entries(operations).map(([operation, handler]) => [
            operation,
            (...args: never[]) =>
              observeOperation(
                `${name}.${operation}`,
                runOperation(handler, args).pipe(Effect.provideService(Database, database))
              )
          ])
        );

        return wrapped as Wrapped<T>;
      })
    )
  });
  const layer = Layer.effect(key, key.make);

  // Public synchronous participants let feature services share a caller-owned transaction.
  // They use that transaction's typed stores and must never hold it across an await.
  return Object.assign(key, { layer }, transactionParticipants);
}
