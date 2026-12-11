import { z } from 'zod';

import { apiKeyProviderIdSchema } from '../entities/ai-provider.entity.ts';

export const apiKeyInputSchema = z.object({
  provider: apiKeyProviderIdSchema,
  apiKey: z.string().min(1).max(8192).regex(/^\S+$/).nullable()
});

export type ApiKeyInput = z.infer<typeof apiKeyInputSchema>;
