import { z } from 'zod';

import { contentSnapshotIdSchema, sourceIdSchema } from '../../api/ids.ts';
import { sourceHistoryTokenSchema } from '../entities/source-history.entity.ts';

export const sourceHistoryInputSchema = z.object({
  sourceId: sourceIdSchema,
  snapshotId: contentSnapshotIdSchema.optional(),
  keepLatest: z.int().min(1).max(100)
});

export const sourceHistoryRetireSchema = sourceHistoryInputSchema.extend({
  token: sourceHistoryTokenSchema
});

export type SourceHistoryInput = z.infer<typeof sourceHistoryInputSchema>;

export type SourceHistoryRetire = z.infer<typeof sourceHistoryRetireSchema>;
