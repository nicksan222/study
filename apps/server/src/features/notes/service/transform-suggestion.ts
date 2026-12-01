/** @file Coordinates saved note evidence and durable transformation field suggestions. */

import { StudyError } from '@study/contracts';
import type { runSelectionContextSchema } from '@study/contracts';
import type {
  transformSuggestionInputSchema,
  transformSuggestionRequestedSchema
} from '@study/contracts';
import { WorkflowControl, triggeredExecutionId, waitingFor } from '@study/server';
import { Effect, Option } from 'effect';
import { WorkflowEngine } from 'effect/workflow';

import { Notes } from './index.ts';
import { transformSuggestionWorkflow } from './transform-suggestion-definition.ts';

/** Compare saved evidence, excluding the identity of the capture itself. */
function evidence(context: typeof runSelectionContextSchema.Type) {
  return JSON.stringify(
    {
      selectionRevision: context.selectionRevision,
      includedNotes: context.includedNotes,
      messages: context.messages,
      inputs: context.inputs
    },
    (_, value: unknown) => (typeof value === 'bigint' ? String(value) : value)
  );
}

/** Runs the suggestion workflow on the native engine, or through application workflow control. */
const suggestionWorkflow = Effect.map(
  Effect.all([
    Effect.serviceOption(WorkflowEngine.WorkflowEngine),
    Effect.serviceOption(WorkflowControl)
  ]),
  ([engine, control]) => ({
    execute: (event: typeof transformSuggestionRequestedSchema.Type) => {
      const execution = WorkflowEngine.WorkflowEngine.use((engine) =>
        engine.execute(transformSuggestionWorkflow, {
          executionId: triggeredExecutionId(event, {
            subscription: 'transform-suggestion',
            workflowVersion: transformSuggestionWorkflow.version
          }),
          payload: { event }
        })
      ).pipe(
        Effect.mapError(
          (error) =>
            new StudyError(error.kind, error.message, {
              retryAfterMs: error.retryAfterMs ?? undefined
            })
        )
      );

      return Option.isSome(engine)
        ? execution.pipe(Effect.provideService(WorkflowEngine.WorkflowEngine, engine.value))
        : Option.isSome(control) && control.value.run
          ? control.value.run(execution)
          : Effect.fail(new StudyError('unsupported', 'Workflow execution is unavailable'));
    }
  })
);

/** Suggestions never rename a note or submit a Page transformation. */
export const suggestTransformField = (input: typeof transformSuggestionInputSchema.Type) =>
  Effect.flatMap(waitingFor({ notes: Notes, workflow: suggestionWorkflow }), (waiting) =>
    waiting(async ({ notes, workflow }) => {
      const capture = {
        noteId: input.noteId,
        additionalNoteIds: input.additionalNoteIds?.length ? input.additionalNoteIds : undefined,
        instruction: '',
        preferences: { language: input.language }
      };
      const event = await notes.requestTransformSuggestion(input);
      const context = await notes.noteContext({ requestId: event.contextRequestId });
      const result = await workflow.execute(event);
      const current = await notes.captureNoteContext({
        ...capture,
        intentKey: crypto.randomUUID()
      });

      if (evidence(context) !== evidence(current))
        throw new StudyError('invalid_input', 'Suggestion context changed');

      return result;
    })()
  );
