import { z } from 'zod';

import { noteIdSchema, projectIdSchema } from '../../api/ids.ts';

export const titleSourceSchema = z.enum(['generated', 'provisional', 'user']);

export const noteSchema = z.object({
  projectIds: z.array(projectIdSchema),
  id: noteIdSchema,
  title: z.string(),
  titleSource: titleSourceSchema,
  archivedAt: z.bigint().nullable(),
  createdAt: z.bigint(),
  updatedAt: z.bigint()
});

export type Note = z.infer<typeof noteSchema>;
