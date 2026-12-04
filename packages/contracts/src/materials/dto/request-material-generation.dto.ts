import { z } from 'zod';

import { projectIdSchema } from '../../ids.ts';
import { contentInputKey } from '../../inputs.ts';
import { materialGenerationShape } from '../entities/material-generation.entity.ts';

export const materialGenerationInputSchema = z
  .object(materialGenerationShape)
  .refine(
    (value) =>
      new Set(value.inputs.map(contentInputKey)).size === value.inputs.length &&
      (value.questionSpec === undefined || value.kind === 'quiz') &&
      (value.quizConfig === undefined ||
        (value.kind === 'quiz' && value.questionSpec === undefined)) &&
      value.projectId !== undefined &&
      value.inputs.length > 0
  );

export type MaterialGenerationInput = z.infer<typeof materialGenerationInputSchema>;

export const requestMaterialGenerationInputSchema = materialGenerationInputSchema;

export const materialGenerationKeySchema = z.object({ requestId: z.string().min(1) });

export type MaterialGenerationKey = z.infer<typeof materialGenerationKeySchema>;

export const retryMaterialGenerationInputSchema = z.object({
  ...materialGenerationKeySchema.shape,
  retryId: z.string().min(1)
});

export type RetryMaterialGenerationInput = z.infer<typeof retryMaterialGenerationInputSchema>;

export const activeMaterialGenerationsInputSchema = z.object({
  projectId: projectIdSchema.optional()
});

export type ActiveMaterialGenerationsInput = z.infer<typeof activeMaterialGenerationsInputSchema>;
