import { z } from 'zod';

export const integrationProviderIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);

const integrationSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('folder') }),
  z.object({ kind: z.literal('file'), extension: z.string().regex(/^\.[a-z0-9]+$/) })
]);

export type IntegrationSource = z.infer<typeof integrationSourceSchema>;

export const integrationProviderSchema = z.object({
  id: integrationProviderIdSchema,
  capabilities: z.array(z.enum(['import', 'export'])),
  /** What an import reads, or null when the provider cannot import. */
  source: integrationSourceSchema.nullable()
});

export type IntegrationProvider = z.infer<typeof integrationProviderSchema>;
