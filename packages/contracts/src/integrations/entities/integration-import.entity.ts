import { z } from 'zod';

export const integrationImportIdSchema = z.uuid().brand<'IntegrationImportId'>();

export type IntegrationImportId = z.infer<typeof integrationImportIdSchema>;
