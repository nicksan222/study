/** @file Coordinates saved note evidence and durable transformation field suggestions. */

import { StudyError } from '@study/contracts';
import type { runSelectionContextSchema } from '@study/contracts';
import type { transformSuggestionInputSchema } from '@study/contracts';
import { asyncOperation, triggeredExecutionId, workflowExecution } from '@study/server';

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

/** Suggestions never rename a note or submit a Page transformation. */
export const suggestTransformField = asyncOperation(
  { notes: Notes, workflow: workflowExecution },
  async ({ notes, workflow }, input: typeof transformSuggestionInputSchema.Type) => {
    const capture = {
      noteId: input.noteId,
      additionalNoteIds: input.additionalNoteIds?.length ? input.additionalNoteIds : undefined,
      instruction: '',
      preferences: { language: input.language }
    };
    const event = await notes.requestTransformSuggestion(input);
    const context = await notes.noteContext({ requestId: event.contextRequestId });
    const result = await workflow.execute(transformSuggestionWorkflow, {
      executionId: triggeredExecutionId(event, {
        subscription: 'transform-suggestion',
        workflowVersion: transformSuggestionWorkflow.version
      }),
      payload: { event }
    });
    const current = await notes.captureNoteContext({
      ...capture,
      intentKey: crypto.randomUUID()
    });

    if (evidence(context) !== evidence(current))
      throw new StudyError('invalid_input', 'Suggestion context changed');

    return result;
  }
);
