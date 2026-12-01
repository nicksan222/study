/** @file Owns attachment wake within this feature. */

import {
  StudyError,
  failureSchema,
  sourceCorrectionRequestedSchema,
  sourceDeletedSchema,
  sourceIndexedSchema,
  sourceProcessingFailedSchema,
  sourceProcessingRequestedSchema,
  sourceProjectChangedSchema
} from '@study/contracts';
import { defineWorkflow, defineWorkflowHandler, isFailure } from '@study/server';
import type { WorkflowContext } from '@study/server';
import { Schema } from 'effect';
import { DurableDeferred } from 'effect/workflow';

import { Notes } from '#server/features/notes/service/index';

import { attachmentGate } from './internal/attachment-gate.ts';
import { noteReplyWorkflow } from './reply.ts';

const sourceWakeEventSchema = Schema.Union([
  sourceIndexedSchema,
  sourceDeletedSchema,
  sourceProjectChangedSchema,
  sourceProcessingFailedSchema,
  sourceProcessingRequestedSchema,
  sourceCorrectionRequestedSchema
]);

export const noteAttachmentWakeWorkflow = defineWorkflow({
  name: 'conversation-attachment-wake',
  version: 1,
  payload: Schema.Struct({ event: sourceWakeEventSchema }),
  success: Schema.Void,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

export const noteAttachmentWakeRegistration = defineWorkflowHandler(noteAttachmentWakeWorkflow, {
  uses: { notes: Notes },
  execute: async (context, { event }) => {
    let after: string | undefined;

    for (;;) {
      const page = await context.notes.replyWakes({ sourceId: event.sourceId, after, limit: 100 });

      for (const row of page) await wakeReply(context, row);

      if (page.length < 100) break;

      after = page.at(-1)!.requestId;
    }
  },
  triggers: (
    [
      'SourceIndexed',
      'SourceDeleted',
      'SourceProjectChanged',
      'SourceProcessingFailed',
      'SourceProcessingRequested',
      'SourceCorrectionRequested'
    ] as const
  ).map((event) => ({
    subscription: `conversation-attachment-wake/${event.toLowerCase()}`,
    event,
    emits: []
  }))
});

export const { handler: noteAttachmentWakeHandler } = noteAttachmentWakeRegistration;

type WakeContext = WorkflowContext<{ notes: typeof Notes }>;

type WakeRow = Awaited<ReturnType<WakeContext['notes']['replyWakes']>>[number];

/** Fail every pending gate of an unusable request, or open the gates whose source is ready. */
async function wakeReply({ notes, deferred }: WakeContext, row: WakeRow) {
  const token = (gate: ReturnType<typeof attachmentGate>) =>
    DurableDeferred.tokenFromExecutionId(gate, {
      workflow: noteReplyWorkflow,
      executionId: row.executionId
    });
  let readiness: Awaited<ReturnType<typeof notes.replyReadiness>>;

  try {
    readiness = await notes.replyReadiness({ requestId: row.requestId });
  } catch (error) {
    if (!isFailure(error) || !['invalid_input', 'not_found', 'unsupported'].includes(error.kind))
      throw error;

    for (const part of row.pendingAttachments) {
      const gate = attachmentGate(part.sourceId, part.requestId);

      await deferred.fail(gate, {
        token: token(gate),
        error: new StudyError('invalid_input', 'Captured attachment is unavailable')
      });
    }

    return;
  }

  for (const part of row.pendingAttachments) {
    if (
      readiness.some((item) => item.sourceId === part.sourceId && item.requestId === part.requestId)
    )
      continue;

    const gate = attachmentGate(part.sourceId, part.requestId);

    await deferred.succeed(gate, { token: token(gate), value: undefined });
  }
}
