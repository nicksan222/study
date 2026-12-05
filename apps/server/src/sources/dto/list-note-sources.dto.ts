import { z } from 'zod';

import { noteIdSchema } from '../../api/ids.ts';

export const noteSourcesInputSchema = z.object({
  noteId: noteIdSchema,
  limit: z.int().min(1).max(1000),
  afterPosition: z.bigint().min(0n).optional()
});

export type NoteSourcesInput = z.infer<typeof noteSourcesInputSchema>;
