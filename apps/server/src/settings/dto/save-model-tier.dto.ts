import { z } from 'zod';

import { modelTiers, tierSetupSchema } from '../entities/llm-settings.entity.ts';

export const saveModelTierSchema = z.object({
  tier: z.enum(modelTiers),
  setup: tierSetupSchema
});

export type SaveModelTierInput = z.infer<typeof saveModelTierSchema>;
