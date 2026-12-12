import { z } from 'zod';

import { projectIdSchema, sourceIdSchema } from '../../api/ids.ts';

export const sourcePageInputSchema = z.object({
  uploadedFor: projectIdSchema.nullable().optional(),
  nameContains: z.string().max(255).optional(),
  projectId: projectIdSchema.optional(),
  limit: z.int().min(1).max(100),
  before: sourceIdSchema.optional()
});

export const countSourcesInputSchema = z.object({ projectId: projectIdSchema });

export type SourcePageInput = z.infer<typeof sourcePageInputSchema>;

export type CountSourcesInput = z.infer<typeof countSourcesInputSchema>;
