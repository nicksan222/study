/** @file Starts a workflow from plain async code on whichever engine the calling runtime has. */

import { StudyError } from '@study/contracts';
import type { Failure } from '@study/contracts';
import { Effect, Option } from 'effect';
import type { Schema } from 'effect';
import { WorkflowEngine } from 'effect/workflow';
import type { Workflow } from 'effect/workflow';

import { bindable, perCall } from '#server/platform/definitions/async-bridge';

import { WorkflowControl } from './control.ts';

/** Failure schemas whose decoded value is the public `Failure`. */
type FailureSchema = Schema.Top & { readonly Type: Failure };

/**
 * A `uses` entry that executes a workflow and awaits its result. Each call reads the caller's
 * context: the native engine when the caller runs inside it, otherwise the runtime's
 * `WorkflowControl`; with neither, execution fails as unsupported.
 */
export const workflowExecution = perCall(
  Effect.map(
    Effect.all([
      Effect.serviceOption(WorkflowEngine.WorkflowEngine),
      Effect.serviceOption(WorkflowControl)
    ]),
    ([engine, control]) =>
      bindable((run) => ({
        execute: <
          Name extends string,
          Payload extends Workflow.AnyStructSchema,
          Success extends Schema.Top,
          Error extends FailureSchema
        >(
          workflow: Workflow.Workflow<Name, Payload, Success, Error>,
          options: { readonly executionId: string; readonly payload: Payload['Type'] }
        ): Promise<Success['Type']> => {
          const execution = WorkflowEngine.WorkflowEngine.use((engine) =>
            engine.execute(workflow, options)
          ).pipe(
            Effect.mapError(
              ({ kind, message, retryAfterMs, resource }) =>
                new StudyError(kind, message, {
                  retryAfterMs: retryAfterMs ?? undefined,
                  ...(resource ? { resource } : {})
                })
            )
          ) as Effect.Effect<Success['Type'], StudyError, WorkflowEngine.WorkflowEngine>;

          return run(
            Option.isSome(engine)
              ? execution.pipe(Effect.provideService(WorkflowEngine.WorkflowEngine, engine.value))
              : Option.isSome(control) && control.value.run
                ? control.value.run(execution)
                : Effect.fail(new StudyError('unsupported', 'Workflow execution is unavailable'))
          );
        }
      }))
  )
);
