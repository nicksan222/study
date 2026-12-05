import { z } from 'zod';

export const integrationProviderIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);

export const integrationProviderSchema = z.object({
  id: integrationProviderIdSchema,
  capabilities: z.array(z.enum(['import', 'export']))
});

export type IntegrationProvider = z.infer<typeof integrationProviderSchema>;
