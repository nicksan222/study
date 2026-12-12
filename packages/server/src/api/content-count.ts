import { z } from 'zod';

import { noteIdSchema, projectIdSchema } from './ids.ts';

/** Counts pages and materials with the same project, note and archive filters. */
export const contentCountInputSchema = z.object({
  projectId: projectIdSchema.optional(),
  noteId: noteIdSchema.optional(),
  archived: z.boolean().default(false)
});
