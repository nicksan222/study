import { z } from 'zod';

import { apiKeyProviderIdSchema } from '#auth/api';

export const availableModelsQuerySchema = z.object({
  provider: z.union([z.literal(1), apiKeyProviderIdSchema])
});

export type AvailableModelsQuery = z.infer<typeof availableModelsQuerySchema>;
