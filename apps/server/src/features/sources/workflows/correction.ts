/** @file Owns correction within this feature. */

import {
  StudyError,
  contentSnapshotIdSchema,
  correctBlockText,
  documentSchema,
  failureSchema,
  sourceCorrectionRequestedSchema
} from '@study/contracts';
import { defineWorkflow, defineWorkflowHandler } from '@study/server';
import { Schema } from 'effect';

import { Sources } from '#server/features/sources/service/index';

import { noticeSourceFailure, publishSource } from './internal/publication.ts';

export const sourceCorrectionWorkflow = defineWorkflow({
  name: 'source-correction',
  version: 1,
  payload: Schema.Struct({ event: sourceCorrectionRequestedSchema }),
  success: contentSnapshotIdSchema,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

/** Applies one block correction to the current document and publishes it as a new snapshot. */
export const sourceCorrectionRegistration = defineWorkflowHandler(sourceCorrectionWorkflow, {
  uses: { sources: Sources },
  execute: async (context, { event }) => {
    try {
      const document = await context.step(
        { name: 'correct-source', success: documentSchema },
        async ({ sources }) => {
          const state = await sources.sourceProcessing(event.sourceId);

          if (
            state.revision !== event.inputVersion ||
            state.requestId !== event.requestId ||
            state.documentId !== event.documentId
          )
            throw new StudyError('invalid_input', 'source correction is stale');

          const current = await sources.sourceDocument(event.sourceId);
          const block = current.document.blocks[event.ordinal];

          if (!block || block.text !== event.before)
            throw new StudyError('invalid_input', 'source block is stale');

          return {
            ...current.document,
            meta: {
              ...current.document.meta,
              corrected: true,
              omissions: [
                ...new Set([
                  ...current.document.meta.omissions,
                  'formatting' as const,
                  'structure' as const
                ])
              ]
            },
            blocks: current.document.blocks.map((item, ordinal) =>
              ordinal === event.ordinal ? correctBlockText(item, event.after) : item
            )
          };
        }
      );

      return await publishSource(context, event, document);
    } catch (error) {
      return noticeSourceFailure(context, event, error);
    }
  },
  triggers: [
    {
      subscription: 'source-correction',
      event: 'SourceCorrectionRequested',
      emits: ['SourceIndexed', 'SourceProcessingFailed']
    }
  ]
});

export const { handler: sourceCorrectionHandler } = sourceCorrectionRegistration;
