import { z } from 'zod';

import { noteIdSchema } from '../../ids.ts';

export const transformSuggestionFieldSchema = z.enum(['title', 'instruction']);

export type TransformSuggestionField = z.infer<typeof transformSuggestionFieldSchema>;

export const transformSuggestionLanguageSchema = z.enum(['english', 'italian']);

export type TransformSuggestionLanguage = z.infer<typeof transformSuggestionLanguageSchema>;

export const transformSuggestionInputSchema = z.object({
  noteId: noteIdSchema,
  additionalNoteIds: z.array(noteIdSchema).max(19).optional(),
  intentKey: z.string().min(1).max(160),
  field: transformSuggestionFieldSchema,
  language: transformSuggestionLanguageSchema
});

export type TransformSuggestionInput = z.infer<typeof transformSuggestionInputSchema>;
