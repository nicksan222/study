import { z } from 'zod';

import { contentSnapshotIdSchema, projectIdSchema, sourceIdSchema } from '../../api/ids.ts';
import { binaryBytesSchema } from '../../api/wire.ts';
import { sourceRevisionSchema } from '../entities/source-processing.entity.ts';

export const sourceIdInputSchema = z.object({ id: sourceIdSchema });

export const createSourceInputSchema = z.object({
  name: z.string().min(1),
  bytes: binaryBytesSchema,
  projectId: projectIdSchema.nullable()
});

export const addLinkInputSchema = z.object({
  url: z.string(),
  projectId: projectIdSchema.nullable(),
  name: z.string().optional()
});

export const requestProcessingInputSchema = sourceIdInputSchema.extend({
  expectedRevision: sourceRevisionSchema
});

export const replaceSourceInputSchema = requestProcessingInputSchema.extend({
  name: z.string(),
  bytes: binaryBytesSchema
});

const setSourceProjectInputSchema = sourceIdInputSchema.extend({
  projectId: projectIdSchema.nullable()
});

export const correctBlockInputSchema = sourceIdInputSchema.extend({
  documentId: contentSnapshotIdSchema,
  ordinal: z.int().min(0),
  before: z.string(),
  after: z.string()
});

export type SourceIdInput = z.infer<typeof sourceIdInputSchema>;

export type CreateSourceInput = z.infer<typeof createSourceInputSchema>;

export type AddLinkInput = z.infer<typeof addLinkInputSchema>;

export type ReplaceSourceInput = z.infer<typeof replaceSourceInputSchema>;

export type RequestProcessingInput = z.infer<typeof requestProcessingInputSchema>;

export type SetSourceProjectInput = z.infer<typeof setSourceProjectInputSchema>;

export type CorrectBlockInput = z.infer<typeof correctBlockInputSchema>;
