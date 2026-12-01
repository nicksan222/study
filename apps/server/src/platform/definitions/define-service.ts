/** @file Constructs an instrumented Effect service from dependency-aware operations. */

import type { StudyError } from '@study/contracts';
import { Context, Effect, Layer } from 'effect';

import { Database } from '#server/platform/database/database';
import {
  asyncContext,
  checkDependencies,
  runAsync
} from '#server/platform/definitions/async-bridge';
import type { AsyncContext, Dependencies } from '#server/platform/definitions/async-bridge';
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

export function defineService<
  const Name extends string,
  T extends Record<string, Operation>,
  E,
  R,
  P extends Record<string, (...args: never[]) => unknown> = Record<never, never>
>(
  name: Name,
  make: Effect.Effect<T, E, R>,
  transactionParticipants?: P
): ReturnType<typeof serviceDefinition<Name, T, E, R, P>>;

/**
 * Declare operations that wait as plain async code. `waiting` turns an async body into an
 * operation; the body receives the named dependencies with Promise-returning methods.
 */
export function defineService<
  const Name extends string,
  D extends Dependencies,
  T extends Record<string, Operation>,
  P extends Record<string, (...args: never[]) => unknown> = Record<never, never>
>(
  name: Name,
  uses: D,
  make: (waiting: Waiting<D>) => T,
  transactionParticipants?: P
): ReturnType<
  typeof serviceDefinition<Name, T, Effect.Error<D[keyof D]>, Effect.Services<D[keyof D]>, P>
>;

export function defineService(
  name: string,
  make:
    | Effect.Effect<Record<string, Operation>, any, any>
    | (() => Generator<Effect.Effect<any, any, any>, Record<string, Operation>, never>)
    | Dependencies,
  ...rest: readonly unknown[]
) {
  if (typeof make === 'function')
    return serviceDefinition(name, Effect.gen(make), rest[0] as Participants);

  if (Effect.isEffect(make)) return serviceDefinition(name, make, rest[0] as Participants);

  const operations = rest[0] as (waiting: Waiting<Dependencies>) => Record<string, Operation>;

  return serviceDefinition(name, Effect.map(waitingFor(make), operations), rest[1] as Participants);
}

/**
 * Resolve named dependencies once and return the `waiting` factory for plain async
 * operations, for services whose construction itself still acquires resources.
 */
export function waitingFor<D extends Dependencies>(
  uses: D
): Effect.Effect<Waiting<D>, Effect.Error<D[keyof D]>, Effect.Services<D[keyof D]>> {
  checkDependencies(uses);

  const resolved = Effect.all(uses as Dependencies) as Effect.Effect<
    { readonly [K in keyof D]: Effect.Success<D[K]> },
    Effect.Error<D[keyof D]>,
    Effect.Services<D[keyof D]>
  >;

  return Effect.map(
    resolved,
    (dependencies): Waiting<D> =>
      (work) =>
      (...args) =>
        runAsync((invocation) => work(asyncContext<D>(invocation, dependencies), ...args))
  );
}

type Participants = Record<string, (...args: never[]) => unknown> | undefined;

/** Turn an async body into a service operation run under the calling fiber. */
export type Waiting<D extends Dependencies> = <A extends unknown[], T>(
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
