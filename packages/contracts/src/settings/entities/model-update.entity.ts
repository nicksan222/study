import { z } from 'zod';

import { apiKeyProviderIdSchema, modelIdSchema, modelTiers } from './llm-settings.entity.ts';

export const modelUpdateSchema = z.object({
  tier: z.enum(modelTiers),
  provider: z.union([z.literal(1), apiKeyProviderIdSchema]),
  model: modelIdSchema,
  previousModel: modelIdSchema.optional()
});

export type ModelUpdate = z.infer<typeof modelUpdateSchema>;

export const modelCatalogSchema = z.record(z.string(), z.array(modelIdSchema));

export type ModelCatalog = z.infer<typeof modelCatalogSchema>;

export const modelSuggestionsSchema = z.record(
  z.string(),
  z.object({
    tiny: modelIdSchema.optional(),
    medium: modelIdSchema.optional(),
    smart: modelIdSchema.optional()
  })
);

export type ModelSuggestions = z.infer<typeof modelSuggestionsSchema>;

export const modelCatalogViewSchema = z.object({
  models: modelCatalogSchema,
  suggestions: modelSuggestionsSchema.optional(),
  recommendations: z.array(modelUpdateSchema)
});

export type ModelCatalogView = z.infer<typeof modelCatalogViewSchema>;

export const modelCatalogRefreshSchema = z.object({
  apiAvailable: z.boolean(),
  chatAvailable: z.boolean()
});

export type ModelCatalogRefresh = z.infer<typeof modelCatalogRefreshSchema>;
