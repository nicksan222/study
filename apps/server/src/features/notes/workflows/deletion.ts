/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Runs retryable note cleanup using native cancellation and guarded Activity.        │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Retains durable ownership and content-free retirement state.                           │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Feature policy uses public participants; native Workflow owns execution.                 │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { failureSchema } from '@study/contracts';
import { noteDeletionRequestedSchema } from '@study/contracts';
import { noteDeletionSchema } from '@study/contracts';
import { defineWorkflow, defineWorkflowHandler } from '@study/server';
import { Schema } from 'effect';

import { Notes } from '#server/features/notes/index';

export const noteDeletionWorkflow = defineWorkflow({
  name: 'session-deletion',
  version: 1,
  payload: Schema.Struct({ event: noteDeletionRequestedSchema }),
  success: noteDeletionSchema,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

export const noteDeletionRegistration = defineWorkflowHandler(noteDeletionWorkflow, {
  uses: { notes: Notes },
  execute: async (context, { event }) => {
    const previous = await context.notes.noteDeletion(event.noteId);

    if (previous.status === 'completed' || previous.attempt !== event.attempt) return previous;

    return context.cleanup({
      name: 'retire-session-content',
      success: noteDeletionSchema,
      executions: ({ notes }) => notes.noteDeletionExecutions(event.noteId),
      publish: ({ notes }) =>
        notes.finishNoteDeletion({ noteId: event.noteId, attempt: event.attempt }),
      settle: ({ notes }, errorKind) =>
        notes.failNoteDeletion({ noteId: event.noteId, errorKind, attempt: event.attempt }),
      failureMessage: 'Note cleanup failed'
    });
  },
  triggers: [{ subscription: 'session-deletion', event: 'NoteDeletionRequested', emits: [] }]
});

export const { handler: noteDeletionHandler } = noteDeletionRegistration;
