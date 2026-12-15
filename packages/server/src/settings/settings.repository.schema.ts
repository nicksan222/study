import { z } from 'zod';

import { tursoHostname } from './dto/connect-turso.dto.ts';
import { databaseNameSchema } from './entities/app-settings.entity.ts';
import {
  modelCatalogSchema,
  modelSuggestionsSchema,
  modelUpdateSchema
} from './entities/model-update.entity.ts';

export const deviceSyncSchema = z.object({
  hostname: tursoHostname,
  database: databaseNameSchema.optional(),
  restore: z.string().optional(),
  authToken: z.string().min(1).optional()
});

export const catalogIdentitySchema = z.object({
  id: z.string(),
  canonical: z.string(),
  family: z.string().optional(),
  releaseDate: z.string()
});

export const catalogIdentitiesSchema = z.record(z.string(), z.array(catalogIdentitySchema));

export const catalogSnapshotSchema = z.object({
  catalog: modelCatalogSchema,
  chatAccount: z.string().nullable().optional(),
  identities: catalogIdentitiesSchema.optional(),
  suggestions: modelSuggestionsSchema.optional(),
  recommendations: z.array(modelUpdateSchema),
  dismissed: z.array(modelUpdateSchema)
});
