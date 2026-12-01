/** @file Owns the source publication checkpoints shared by ingestion and correction. */

import { contentSnapshotIdSchema } from '@study/contracts';
import type {
  documentSchema,
  sourceCorrectionRequestedSchema,
  sourceProcessingRequestedSchema
} from '@study/contracts';
import { isFailure } from '@study/server';
import type { WorkflowContext } from '@study/server';
import { Schema } from 'effect';

import type { Sources } from '#server/features/sources/service/index';

type SourceWorkflow = Pick<WorkflowContext<{ sources: typeof Sources }>, 'publish'>;

type SourceEvent =
  | typeof sourceProcessingRequestedSchema.Type
  | typeof sourceCorrectionRequestedSchema.Type;

/** Publish the processing failure for user-actionable kinds, then rethrow `error`. */
export async function noticeSourceFailure(
  { publish }: SourceWorkflow,
  event: SourceEvent,
  error: unknown
): Promise<never> {
  if (!isFailure(error)) throw error;

  if (!['auth', 'config', 'model_unavailable', 'cancelled'].includes(error.kind))
    await publish({ name: 'notice-source-failure', success: Schema.Void }, async ({ sources }) => {
      try {
        await sources.noticeSourceProcessingFailure(event);
      } catch (cause) {
        if (!isFailure(cause) || cause.kind !== 'not_found') throw cause;
      }
    });

  throw error;
}

/** Publish the decoded document as the source's current snapshot. */
export function publishSource(
  { publish }: SourceWorkflow,
  event: SourceEvent,
  document: typeof documentSchema.Type
) {
  return publish({ name: 'publish-source', success: contentSnapshotIdSchema }, ({ sources }) =>
    sources.publishSourceDocument({ event, document })
  );
}
