import { z } from 'zod';

import { pageIdSchema, pageVersionIdSchema } from '../../ids.ts';
import { versionSchema } from './page.entity.ts';

export const editOutcomeSchema = z.object({
  outcome: z.enum(['saved', 'conflict']),
  replayed: z.boolean(),
  expectedVersionId: pageVersionIdSchema,
  currentVersionId: pageVersionIdSchema,
  submittedVersionId: pageVersionIdSchema
});

export type EditOutcome = z.infer<typeof editOutcomeSchema>;

export const createGeneratedOutcomeSchema = z.object({
  pageId: pageIdSchema,
  version: versionSchema,
  replayed: z.boolean()
});

export type CreateGeneratedOutcome = z.infer<typeof createGeneratedOutcomeSchema>;
