/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Wraps native activities with retry policy based on typed failure kinds. Transient  │
 * │ failures use durable delayed retries, while configuration failures register persisted    │
 * │ waits until settings change.                                                             │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exports retryDisposition, retryResumableActivity. Transient failures use durable       │
 * │   delayed retries, while configuration failures register persisted waits until settings  │
 * │   change.                                                                                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Wraps native Activity execution using StudyError kinds and durable clocks/deferreds;     │
 * │ workflow ownership protects wait registration.                                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { failureSchema, isRetryable, needsSetup, StudyError } from '@study/contracts';
import type { ErrorKind, Failure } from '@study/contracts';
import { workflow_configuration_waits } from '@study/db';
import { Cause, Effect, Result, Schema } from 'effect';
import { Activity, DurableClock, DurableDeferred } from 'effect/workflow';

import { Database } from '#server/platform/database/database';
import { recordConfigurationWait } from '#server/platform/observability/index';
import { WorkflowConfiguration } from '#server/platform/workflows/configuration';
import { currentWorkflowActivityOwner } from '#server/platform/workflows/ownership';
import { workflowStore } from '#server/platform/workflows/store';

/** Persist failure state without allowing settlement failure to hide the original kind. */
export function settleWorkflowFailure<E, R>(
  cause: Cause.Cause<unknown>,
  message: string,
  settle: (kind: ErrorKind) => Effect.Effect<unknown, E, R>
) {
  if (Cause.hasInterrupts(cause)) return Effect.interrupt;

  const failure = Cause.squash(cause);
  // Activity failures arrive decoded from the failure schema, not as StudyError instances.
  const kind =
    failure instanceof StudyError || Schema.is(failureSchema)(failure) ? failure.kind : 'internal';
  const error = new StudyError(kind, message);

  return settle(kind).pipe(
    Effect.uninterruptible,
    Effect.catchCause(() => Effect.fail(error)),
    Effect.andThen(Effect.fail(error))
  );
}

/** Classify a typed failure without relying on provider error text. */
export function retryDisposition(
  error: Pick<Failure, 'kind'>
): 'configuration' | 'delayed' | 'terminal' {
  if (needsSetup(error.kind)) return 'configuration';

  if (isRetryable(error.kind)) return 'delayed';

  return 'terminal';
}

/** Retry canonical failures using native activity attempts, deferreds and durable clocks. */
export function retryResumableActivity<
  S extends Schema.Constraint,
  E extends Schema.Constraint & { readonly Type: Failure },
  R
>(activity: Activity.Activity<S, E, R>, options: { maxRetries?: number; delayMs?: number } = {}) {
  const maxRetries = options.maxRetries ?? 3;
  const delayMs = options.delayMs ?? 1000;

  if (
    !Number.isSafeInteger(maxRetries) ||
    maxRetries < 0 ||
    maxRetries > 10 ||
    !Number.isSafeInteger(delayMs) ||
    delayMs < 1 ||
    delayMs > 60_000
  )
    throw new RangeError('Invalid durable retry policy');

  return Effect.gen(function* () {
    const configuration = yield* WorkflowConfiguration;
    const { store: context } = yield* Database;
    let delayed = 0;
    let failures = 0;

    for (let attempt = 1; ; attempt++) {
      const observed = yield* Activity.make({
        name: `${activity.name}/configuration-revision`,
        success: Schema.String,
        error: failureSchema,
        execute: configuration.revision
      }).pipe(Effect.provideService(Activity.CurrentAttempt, attempt));
      const result = yield* Effect.result(
        activity.pipe(Effect.provideService(Activity.CurrentAttempt, attempt))
      );

      if (Result.isSuccess(result)) return result.success;

      // Local saturation has not attempted provider work. Persist a native wait without
      // spending the bounded provider/configuration failure budget.
      if (result.failure.resource === 'ai_capacity') {
        yield* DurableClock.sleep({
          name: `${activity.name}/capacity/${attempt}`,
          duration: delayMs,
          inMemoryThreshold: 0
        });
        continue;
      }

      if (failures++ >= maxRetries) return yield* Effect.fail(result.failure);

      const disposition = retryDisposition(result.failure);

      if (disposition === 'terminal') return yield* Effect.fail(result.failure);

      if (disposition === 'delayed') {
        if (delayed++ >= maxRetries) return yield* Effect.fail(result.failure);

        yield* DurableClock.sleep({
          name: `${activity.name}/retry/${attempt}`,
          duration: Math.max(
            result.failure.retryAfterMs ?? 0,
            Math.min(delayMs * 2 ** (delayed - 1), 60_000)
          ),
          inMemoryThreshold: 0
        });
        continue;
      }

      const deferred = DurableDeferred.make(`${activity.name}/configuration/${attempt}`);

      yield* Activity.make({
        name: `${activity.name}/register-configuration-wait`,
        error: failureSchema,
        execute: Effect.gen(function* () {
          const owner = yield* currentWorkflowActivityOwner;

          const registered = yield* Effect.try({
            try: () =>
              context.transaction(['workflows'], (context) => {
                workflowStore(context).capturePublication(owner.executionId);

                return (
                  Number(
                    context.db.orm
                      .insert(workflow_configuration_waits)
                      .values({
                        execution_id: owner.executionId,
                        deferred_name: deferred.name,
                        observed_revision: observed,
                        reason: needsSetup(result.failure.kind) ? result.failure.kind : null
                      })
                      .onConflictDoNothing()
                      .run().changes
                  ) === 1
                );
              }),
            catch: (cause) =>
              cause instanceof StudyError
                ? cause
                : new StudyError('internal', 'Workflow configuration wait failed', { cause })
          });

          if (registered) yield* recordConfigurationWait();
        })
      }).pipe(Effect.provideService(Activity.CurrentAttempt, attempt));
      yield* DurableDeferred.await(deferred);
    }
  });
}
