import { z } from 'zod';

import { errorKindSchema } from '../../api/errors.ts';
import { noteIdSchema } from '../../api/ids.ts';

/** Deletion is accepted before cleanup completes; failures contain no captured content. */
export const noteDeletionSchema = z.object({
  noteId: noteIdSchema,
  operationId: z.string(),
  status: z.enum(['pending', 'failed', 'completed']),
  errorKind: errorKindSchema.nullable(),
  attempt: z.int(),
  completedAt: z.bigint().nullable()
});

export type NoteDeletion = z.infer<typeof noteDeletionSchema>;
