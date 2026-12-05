/** Exact deletion scope and content-free durable cleanup status. */
import { z } from 'zod';

import { errorKindSchema } from '../../api/errors.ts';
import { materialIdSchema, materialVersionIdSchema, noteIdSchema } from '../../api/ids.ts';

export const materialDeletionPreviewSchema = z.object({
  materialId: materialIdSchema,
  token: z.string(),
  versionIds: z.array(materialVersionIdSchema),
  noteIds: z.array(noteIdSchema),
  privateRequestIds: z.array(z.string())
});

export type MaterialDeletionPreview = z.infer<typeof materialDeletionPreviewSchema>;

export const materialDeletionSchema = z.object({
  materialId: materialIdSchema,
  operationId: z.string(),
  materialIds: z.array(materialIdSchema),
  status: z.enum(['pending', 'failed', 'completed']),
  phase: z.enum(['accepted', 'retired', 'completed']),
  attempt: z.int(),
  errorKind: errorKindSchema.nullable(),
  completedAt: z.bigint().nullable()
});

export type MaterialDeletion = z.infer<typeof materialDeletionSchema>;
