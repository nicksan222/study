import { z } from 'zod';

import { contentSnapshotIdSchema, sourceIdSchema } from '../../api/ids.ts';

export const sourceRevisionSchema = z.int().gt(0);

const requestIdSchema = z.string().min(1).nullable();

/** Processing identity is separate from immutable source metadata. */
export const sourceProcessingSchema = z.object({
  sourceId: sourceIdSchema,
  revision: sourceRevisionSchema,
  requestId: requestIdSchema,
  documentId: contentSnapshotIdSchema.nullable()
});

export type SourceProcessing = z.infer<typeof sourceProcessingSchema>;

/** The current processing request and evidence of its durable dispatch and publication. */
export const sourceProcessingJobSchema = sourceProcessingSchema.extend({
  publishedRequestId: requestIdSchema,
  requestedAtMs: z.int().min(0).nullable()
});

export type SourceProcessingJob = z.infer<typeof sourceProcessingJobSchema>;
