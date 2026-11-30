/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Constructs an Effect service from dependency-aware operations and wraps each       │
 * │ operation with error normalization and observability. The inferred service interface     │
 * │ retains operation inputs and outputs.                                                    │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exports defineService. The inferred service interface retains operation inputs and     │
 * │   outputs.                                                                               │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Feature modules use this typed declaration helper; it checks contracts but leaves domain │
 * │ data and business policy in the feature.                                                 │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import type { StudyError } from '@study/contracts';
import { Context, Effect, Layer } from 'effect';

import { Database } from '#server/platform/database/database';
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

export function defineService(
  name: string,
  make:
    | Effect.Effect<Record<string, Operation>, any, any>
    | (() => Generator<Effect.Effect<any, any, any>, Record<string, Operation>, never>),
  transactionParticipants?: Record<string, (...args: never[]) => unknown>
) {
  return serviceDefinition(
    name,
    typeof make === 'function' ? Effect.gen(make) : make,
    transactionParticipants
  );
}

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
