import { z } from 'zod';

import { materialVersionIdSchema } from '../ids.ts';
import { materialContentInputSchema } from '../materials/entities/material-content.entity.ts';
import { materialGenerationSnapshotSchema } from '../materials/entities/material-generation.entity.ts';
import { materialKindSchema } from '../materials/entities/material.entity.ts';

export const materialNoveltyItemSchema = z.object({
  prompt: z.string().max(4000),
  key: z.string().max(24000)
});

/** Comparison references do not retain prior exercise bodies after retirement. */
export const materialGenerationHistoryReferencesSchema = z.object({
  versions: z.array(materialVersionIdSchema).max(20),
  limited: z.boolean()
});

export type MaterialGenerationHistoryReferences = z.infer<
  typeof materialGenerationHistoryReferencesSchema
>;

export const materialGenerationHistorySchema = z.object({
  items: z
    .array(z.object({ ...materialNoveltyItemSchema.shape, versionId: materialVersionIdSchema }))
    .max(100),
  limited: z.boolean()
});

export type MaterialGenerationHistory = z.infer<typeof materialGenerationHistorySchema>;

export const materialGenerationPlanSchema = z.object({
  focus: z.array(z.string().min(1).max(300)).min(1).max(16)
});

export type MaterialGenerationPlan = z.infer<typeof materialGenerationPlanSchema>;

export const materialNoveltyReviewSchema = z.object({
  duplicates: z
    .array(
      z.object({
        index: z.int().min(0).max(49),
        reason: z.enum(['history_duplicate', 'candidate_duplicate'])
      })
    )
    .max(50)
});

export type MaterialNoveltyReview = z.infer<typeof materialNoveltyReviewSchema>;

export const materialGenerationPlanInputSchema = z.object({
  kind: materialKindSchema,
  request: z.string().max(101000),
  history: materialGenerationHistorySchema
});

export const materialNoveltyReviewInputSchema = z.object({
  history: materialGenerationHistorySchema,
  candidate: materialContentInputSchema
});

/** Procedure receipts retain references rather than readable historical exercise bodies. */
export const materialGenerationProcedureInputSchema = z.object({
  request: materialGenerationSnapshotSchema,
  generationEventId: z.string().min(1)
});

export const materialGenerationHistoryInputSchema = z.object({ requestId: z.string().min(1) });

export const materialGenerationPlanProcedureInputSchema = z.object({
  ...materialGenerationProcedureInputSchema.shape,
  prompt: z.string().max(101000),
  history: materialGenerationHistoryReferencesSchema
});

export const materialGenerationCandidateInputSchema = z.object({
  ...materialGenerationProcedureInputSchema.shape,
  prompt: z.string(),
  plan: materialGenerationPlanSchema,
  history: materialGenerationHistoryReferencesSchema,
  feedback: z.string(),
  scope: z.string().min(1)
});

export const materialNoveltyProcedureInputSchema = z.object({
  ...materialGenerationProcedureInputSchema.shape,
  history: materialGenerationHistoryReferencesSchema,
  candidate: materialContentInputSchema
});
