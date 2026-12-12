import { z } from 'zod';

import { contentSnapshotIdSchema, sourceIdSchema } from '../../api/ids.ts';
import { extractionIdentitySchema } from './extraction.entity.ts';

export const sourceHistoryTokenSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const sourceHistoryPreviewSchema = z.object({
  sourceId: sourceIdSchema,
  snapshotId: contentSnapshotIdSchema.optional(),
  keepLatest: z.int().min(1).max(100),
  name: z.string(),
  token: sourceHistoryTokenSchema,
  candidates: z.array(extractionIdentitySchema),
  blockedSnapshotIds: z.array(contentSnapshotIdSchema),
  semantics: z.literal('retire_extractions_keep_original_revisions')
});

export type SourceHistoryPreview = z.infer<typeof sourceHistoryPreviewSchema>;
