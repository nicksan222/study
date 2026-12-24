import { z } from 'zod';

import { modelIdSchema } from './llm-settings.entity.ts';

/** A model the connected account or key may use now, as its provider lists it. */
const availableModelSchema = z.object({
  id: modelIdSchema,
  name: z.string(),
  description: z.string().optional(),
  /** ISO calendar date, or year and month. */
  released: z.string().optional(),
  /** US dollars per million tokens. */
  price: z.object({ input: z.number().min(0), output: z.number().min(0) }).optional()
});

export type AvailableModel = z.infer<typeof availableModelSchema>;

export const availableModelsSchema = z.object({
  models: z.array(availableModelSchema),
  /** What the provider runs for a task without a choice of its own, when Study fixes one. */
  defaultModel: modelIdSchema.optional()
});

export type AvailableModels = z.infer<typeof availableModelsSchema>;
