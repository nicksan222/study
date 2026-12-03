/** @file Constructs canonical native workflow activities from effects or lazy generators. */

import { failureSchema } from '@study/contracts';
import type { Failure } from '@study/contracts';
import { Effect } from 'effect';
import type { Schema, Scope } from 'effect';
import { Activity } from 'effect/workflow';
import type { WorkflowEngine } from 'effect/workflow';

import { retryResumableActivity } from '#server/platform/workflows/retry';

type Definition<S extends Schema.Constraint> = { readonly name: string; readonly success?: S };

type Owned<R> = Exclude<
  R,
  WorkflowEngine.WorkflowInstance | WorkflowEngine.WorkflowEngine | Scope.Scope
>;

type Native<S extends Schema.Constraint, R> = Activity.Activity<S, typeof failureSchema, Owned<R>>;

type Resumable<S extends Schema.Constraint, R> = ReturnType<
  typeof retryResumableActivity<S, typeof failureSchema, Owned<R>>
>;

type AnyDefinition = Definition<Schema.Constraint> & {
  readonly execute:
    | Effect.Effect<any, Failure, any>
    | (() => Generator<Effect.Effect<any, Failure, any>, any, never>);
};

export function defineActivity<
  S extends Schema.Constraint = Schema.Void,
  Y extends Effect.Effect<any, Failure, any> = never
>(
  definition: Definition<S> & { readonly execute: () => Generator<Y, NoInfer<S['Type']>, never> }
): Native<S, Effect.Services<Y>>;

export function defineActivity<S extends Schema.Constraint = Schema.Void, R = never>(
  definition: Definition<S> & { readonly execute: Effect.Effect<NoInfer<S['Type']>, Failure, R> }
): Native<S, R>;

export function defineActivity(definition: AnyDefinition) {
  return nativeActivity(definition);
}

function nativeActivity({ execute, ...definition }: AnyDefinition) {
  return Activity.make({
    ...definition,
    error: failureSchema,
    execute: typeof execute === 'function' ? Effect.gen(execute) : execute
  });
}

type RetryOptions = Parameters<typeof retryResumableActivity>[1];

/** Keep durable retry and configuration waits around the same native checkpoint. */
export function resumableActivity<
  S extends Schema.Constraint = Schema.Void,
  Y extends Effect.Effect<any, Failure, any> = never
>(
  definition: Definition<S> & { readonly execute: () => Generator<Y, NoInfer<S['Type']>, never> },
  options?: RetryOptions
): Resumable<S, Effect.Services<Y>>;

export function resumableActivity<S extends Schema.Constraint = Schema.Void, R = never>(
  definition: Definition<S> & { readonly execute: Effect.Effect<NoInfer<S['Type']>, Failure, R> },
  options?: RetryOptions
): Resumable<S, R>;

export function resumableActivity(definition: AnyDefinition, options?: RetryOptions) {
  return retryResumableActivity(nativeActivity(definition), options);
}
