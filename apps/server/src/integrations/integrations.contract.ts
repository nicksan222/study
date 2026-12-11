import { z } from 'zod';

import { allDependencies, mutation, query } from '../api/protocol.ts';
import {
  integrationImportKeySchema,
  integrationImportsInputSchema,
  previewIntegrationInputSchema,
  providersInputSchema,
  startIntegrationImportSchema
} from './dto/integration-inputs.dto.ts';
import { integrationImportSchema } from './entities/integration-import.entity.ts';
import { integrationProviderSchema } from './entities/integration-provider.entity.ts';

const reads = { dependencies: allDependencies, refresh: 'external' } as const;

const writes = { changes: ['integrations'] } as const;

export const integrationsContract = {
  providers: query(providersInputSchema, z.array(integrationProviderSchema), reads),
  previewImport: mutation(previewIntegrationInputSchema, integrationImportSchema, writes),
  startImport: mutation(startIntegrationImportSchema, integrationImportSchema, writes),
  import: query(integrationImportKeySchema, integrationImportSchema, reads),
  imports: query(integrationImportsInputSchema, z.array(integrationImportSchema), reads),
  cancelImport: mutation(integrationImportKeySchema, integrationImportSchema, writes),
  retryImport: mutation(integrationImportKeySchema, integrationImportSchema, writes)
};
