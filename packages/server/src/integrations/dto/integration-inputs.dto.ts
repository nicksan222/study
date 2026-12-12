import { z } from 'zod';

import { projectIdSchema } from '../../api/ids.ts';
import { integrationImportIdSchema } from '../entities/integration-import.entity.ts';
import { integrationInputSchema } from '../entities/integration-plan.entity.ts';
import { integrationProviderIdSchema } from '../entities/integration-provider.entity.ts';

export const providersInputSchema = z.object({});

export const previewIntegrationInputSchema = integrationInputSchema.extend({
  providerId: integrationProviderIdSchema,
  sourceKey: z.string().trim().min(1).max(200)
});

export type PreviewIntegrationInput = z.infer<typeof previewIntegrationInputSchema>;

export const integrationImportKeySchema = z.object({ id: integrationImportIdSchema });

export type IntegrationImportKey = z.infer<typeof integrationImportKeySchema>;

export const startIntegrationImportSchema = integrationImportKeySchema.extend({
  projectId: projectIdSchema.optional(),
  excludedKeys: z.array(z.string()).max(2000)
});

export type StartIntegrationImportInput = z.infer<typeof startIntegrationImportSchema>;

export const integrationImportsInputSchema = z.object({ limit: z.int().min(1).max(100) });

export type IntegrationImportsInput = z.infer<typeof integrationImportsInputSchema>;
