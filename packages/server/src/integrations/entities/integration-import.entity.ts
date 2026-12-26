import { z } from 'zod';

import { errorKindSchema } from '#api/errors';
import { noteIdSchema, projectIdSchema } from '#api/ids';

import { integrationWarningSchema } from './integration-plan.entity.ts';
import { integrationProviderIdSchema } from './integration-provider.entity.ts';

export const integrationImportIdSchema = z.uuid().brand<'IntegrationImportId'>();

export type IntegrationImportId = z.infer<typeof integrationImportIdSchema>;

const integrationImportItemSchema = z.object({
  key: z.string(),
  title: z.string(),
  status: z.enum(['pending', 'imported', 'unchanged', 'conflict', 'excluded', 'failed']),
  noteId: noteIdSchema.nullable(),
  errorKind: errorKindSchema.nullable()
});

export const integrationImportSchema = z.object({
  id: integrationImportIdSchema,
  providerId: integrationProviderIdSchema,
  sourceKey: z.string(),
  status: z.enum(['preview', 'running', 'completed', 'cancelled', 'failed']),
  /** Original destination scope; retained for identity even if that project is later deleted. */
  projectId: projectIdSchema.nullable(),
  attempt: z.int(),
  items: z.array(integrationImportItemSchema),
  warnings: z.array(integrationWarningSchema),
  errorKind: errorKindSchema.nullable(),
  /** When the export was read, in Unix milliseconds. */
  createdAtMs: z.int()
});

export type IntegrationImport = z.infer<typeof integrationImportSchema>;
