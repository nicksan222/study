import { z } from 'zod';

import { noteIdSchema } from '../../api/ids.ts';
import { noteArchiveTargetSchema } from '../entities/archived-note-item.entity.ts';

export const noteArchiveInputSchema = z.object({ noteId: noteIdSchema });

export type NoteArchiveInput = z.infer<typeof noteArchiveInputSchema>;

export const setNoteItemArchivedSchema = z.object({
  ...noteArchiveInputSchema.shape,
  target: noteArchiveTargetSchema,
  archived: z.boolean()
});

export type SetNoteItemArchived = z.infer<typeof setNoteItemArchivedSchema>;
