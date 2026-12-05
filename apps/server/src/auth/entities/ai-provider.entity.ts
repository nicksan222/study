import { z } from 'zod';

import { apiKeyProviderIdSchema } from '../../settings/entities/llm-settings.entity.ts';

export const aiProviderSchema = z.object({
  id: apiKeyProviderIdSchema,
  name: z.string(),
  configured: z.boolean()
});

export type AiProvider = z.infer<typeof aiProviderSchema>;
