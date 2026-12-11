import { z } from 'zod';

/** Checks ID syntax; AuthService checks whether the provider is supported. */
export const apiKeyProviderIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);

export const aiProviderSchema = z.object({
  id: apiKeyProviderIdSchema,
  name: z.string(),
  configured: z.boolean()
});

export type AiProvider = z.infer<typeof aiProviderSchema>;
