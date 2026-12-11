import { z } from 'zod';

import { noteIdSchema } from '../../api/ids.ts';
import { executionCursorSchema } from '../../workflows/entities/execution.entity.ts';
import { noteWorkItemSchema } from '../entities/note-work.entity.ts';

export const noteWorkInputSchema = z.object({
  noteId: noteIdSchema,
  limit: z.int().min(1).max(100),
  before: executionCursorSchema.optional()
});

export type NoteWorkInput = z.infer<typeof noteWorkInputSchema>;

export const noteWorkPageSchema = z.object({
  items: z.array(noteWorkItemSchema),
  next: executionCursorSchema.nullable()
});

export type NoteWorkPage = z.infer<typeof noteWorkPageSchema>;
