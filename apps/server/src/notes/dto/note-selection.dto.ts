import { z } from 'zod';

import { noteIdSchema } from '../../api/ids.ts';
import {
  noteContextIntentSchema,
  selectionTargetsSchema
} from '../entities/note-context.entity.ts';

export const noteSelectionInputSchema = z.object({ noteId: noteIdSchema });

export type NoteSelectionInput = z.infer<typeof noteSelectionInputSchema>;

export const updateNoteSelectionSchema = z.object({
  noteId: noteIdSchema,
  expectedRevision: z.bigint(),
  targets: selectionTargetsSchema
});

export type UpdateNoteSelection = z.infer<typeof updateNoteSelectionSchema>;

export const captureNoteContextSchema = noteContextIntentSchema.omit({ askDigest: true });

export type CaptureNoteContext = z.infer<typeof captureNoteContextSchema>;
