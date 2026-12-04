import { z } from 'zod';

import { messageIdSchema, noteIdSchema, versionIdSchema } from '../../ids.ts';

export const noteAssistantInputSchema = z.object({ noteId: noteIdSchema });

export type NoteAssistantInput = z.infer<typeof noteAssistantInputSchema>;

export const assistantNoteInputSchema = z.object({ id: noteIdSchema.optional() });

export type AssistantNoteInput = z.infer<typeof assistantNoteInputSchema>;

export const assistantChatStartSchema = z.object({ key: z.string().min(1).max(200) });

export type AssistantChatStart = z.infer<typeof assistantChatStartSchema>;

export const assistantContextInputSchema = z.object({ noteId: noteIdSchema });

export type AssistantContextInput = z.infer<typeof assistantContextInputSchema>;

export const assistantAskInputSchema = z.object({
  noteId: noteIdSchema.optional(),
  text: z.string().min(1).max(100000),
  intentKey: z.string().min(1).max(200)
});

export type AssistantAskInput = z.infer<typeof assistantAskInputSchema>;

export const assistantCompactionInputSchema = z.object({
  noteId: noteIdSchema,
  throughMessageId: messageIdSchema
});

export type AssistantCompactionInput = z.infer<typeof assistantCompactionInputSchema>;

export const assistantToolKeySchema = z.object({
  versionId: versionIdSchema,
  name: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
  ordinal: z.int().min(1).max(100)
});

export type AssistantToolKey = z.infer<typeof assistantToolKeySchema>;

export const assistantToolIntentSchema = z.object({
  ...assistantToolKeySchema.shape,
  input: z.json()
});

export type AssistantToolIntent = z.infer<typeof assistantToolIntentSchema>;

export const assistantToolResultSchema = z.object({
  ...assistantToolKeySchema.shape,
  result: z.json()
});

export type AssistantToolResult = z.infer<typeof assistantToolResultSchema>;
