import { z } from 'zod';

import { noteIdSchema, projectIdSchema } from '../../ids.ts';
import { noteSchema } from '../entities/note.entity.ts';

export const noteCursorSchema = z.object({ updatedAt: z.bigint(), id: noteIdSchema });

export type NoteCursor = z.infer<typeof noteCursorSchema>;

export const notePageInputSchema = z.object({
  limit: z.int().min(1).max(100),
  project: projectIdSchema.nullable().optional(),
  before: noteCursorSchema.optional()
});

export type NotePageInput = z.infer<typeof notePageInputSchema>;

export const notePageSchema = z.object({
  items: z.array(noteSchema),
  next: noteCursorSchema.nullable()
});

export type NotePage = z.infer<typeof notePageSchema>;
