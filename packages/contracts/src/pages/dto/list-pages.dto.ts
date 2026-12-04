import { z } from 'zod';

import { noteIdSchema, pageIdSchema, pageVersionIdSchema, projectIdSchema } from '../../ids.ts';

const limit = z.int().min(1).max(100).default(30);

const archived = z.boolean().default(false);

export const listSchema = z.object({
  limit,
  cursor: pageIdSchema.optional(),
  projectId: projectIdSchema.optional(),
  noteId: noteIdSchema.optional(),
  archived
});

export const versionsSchema = z.object({
  pageId: pageIdSchema,
  limit,
  cursor: pageVersionIdSchema.optional()
});

export const countInputSchema = z.object({
  projectId: projectIdSchema.optional(),
  noteId: noteIdSchema.optional(),
  archived
});

export const mergesInputSchema = z.object({
  projectId: projectIdSchema.optional(),
  studyNotes: z.boolean().optional()
});

export type ListPagesInput = z.infer<typeof listSchema>;

export type ListVersionsInput = z.infer<typeof versionsSchema>;

export type CountPagesInput = z.infer<typeof countInputSchema>;

export type ListMergesInput = z.infer<typeof mergesInputSchema>;
