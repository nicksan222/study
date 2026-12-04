import { z } from 'zod';

import { noteIdSchema, recordingIdSchema } from '../../ids.ts';

/** Internal transaction participants copy content into the same new notebook. */
export const copyNoteContentSchema = z.object({
  noteIds: z.array(noteIdSchema).min(2).max(20),
  targetNoteId: noteIdSchema
});

export type CopyNoteContent = z.infer<typeof copyNoteContentSchema>;

export const recordingCopySchema = z.object({
  originalId: recordingIdSchema,
  copiedId: recordingIdSchema
});

export type RecordingCopy = z.infer<typeof recordingCopySchema>;
