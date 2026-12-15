/** Explicit retention never schedules destructive work. Exact acceptance pins the entire impact. */
import { z } from 'zod';

import { errorKindSchema } from '../../api/errors.ts';
import { materialIdSchema, materialVersionIdSchema } from '../../api/ids.ts';
import { MaterialHistoryValidation } from './material-history.validation.ts';

const historyPolicySchema = z.object({ keepLatest: z.int().min(1).max(1000) });

export const historyScopeSchema = z.object({
  materialId: materialIdSchema,
  policy: historyPolicySchema
});

export type HistoryScope = z.infer<typeof historyScopeSchema>;

export const historyOperationIdSchema = z.string().min(1).max(200);

export const historyVersionIdsSchema = z
  .array(materialVersionIdSchema)
  .max(100)
  .refine(MaterialHistoryValidation.uniqueVersionIds);

export const historyPreviewSchema = z.object({
  ...historyScopeSchema.shape,
  token: z.string(),
  candidateIds: historyVersionIdsSchema,
  hasMore: z.boolean(),
  protected: z.array(
    z.object({ versionId: materialVersionIdSchema, reason: z.enum(['keep_latest', 'draft']) })
  ),
  references: z.array(
    z.object({
      versionId: materialVersionIdSchema,
      dependentVersionId: materialVersionIdSchema,
      relationship: z.literal('parent')
    })
  ),
  privateRequestIds: z.array(z.string()),
  /** UTF-8 bytes in stored body columns; source BLOB lengths are reported separately. */
  removedBodyBytes: z.bigint(),
  byteSemantics: z.literal('learning_body_columns')
});

export type HistoryPreview = z.infer<typeof historyPreviewSchema>;

export const historyPruneSchema = z.object({
  operationId: historyOperationIdSchema,
  materialId: materialIdSchema,
  policy: historyPolicySchema,
  candidateIds: historyVersionIdsSchema,
  status: z.enum(['pending', 'failed', 'completed']),
  attempt: z.int(),
  errorKind: errorKindSchema.nullable(),
  completedAt: z.bigint().nullable()
});

export type HistoryPrune = z.infer<typeof historyPruneSchema>;
