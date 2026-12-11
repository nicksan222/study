import { z } from 'zod';

import { projectIdSchema } from '../../api/ids.ts';
import { projectSchema } from '../entities/project.entity.ts';

export const projectPageInputSchema = z.object({
  limit: z.int().min(1).max(100),
  before: projectIdSchema.optional()
});

export type ProjectPageInput = z.infer<typeof projectPageInputSchema>;

export const projectPageSchema = z.object({
  items: z.array(projectSchema),
  next: projectIdSchema.nullable()
});

export type ProjectPage = z.infer<typeof projectPageSchema>;
