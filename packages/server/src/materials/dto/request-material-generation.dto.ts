import { z } from 'zod';

import { projectIdSchema } from '../../api/ids.ts';
import { materialGenerationShape } from '../entities/material-generation.entity.ts';
import { RequestMaterialGenerationValidation } from './request-material-generation.validation.ts';

export const materialGenerationInputSchema = z
  .object(materialGenerationShape)
  .refine(RequestMaterialGenerationValidation.consistentRequest);

export type MaterialGenerationInput = z.infer<typeof materialGenerationInputSchema>;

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
