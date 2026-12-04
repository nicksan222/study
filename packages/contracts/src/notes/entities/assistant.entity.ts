import { z } from 'zod';

import { messageIdSchema, noteIdSchema } from '../../ids.ts';
import { assistantContextBudget } from '../assistant-context-budget.ts';
import { noteSchema } from './note.entity.ts';

/** The latest completed reply previews a chat in navigation. */
export const assistantChatSchema = z.object({
  ...noteSchema.shape,
  preview: z.string().nullable()
});

export type AssistantChat = z.infer<typeof assistantChatSchema>;

export const assistantMemorySchema = z.object({
  noteId: noteIdSchema,
  throughMessageId: messageIdSchema,
  summary: z.string().min(1).max(assistantContextBudget.summary),
  updatedAtMs: z.bigint()
});

export type AssistantMemory = z.infer<typeof assistantMemorySchema>;

export const assistantContextSchema = z.object({
  estimatedTokens: z.int(),
  maxTokens: z.int(),
  autoCompact: z.literal(true),
  lastCompactedAtMs: z.bigint().nullable()
});

export type AssistantContext = z.infer<typeof assistantContextSchema>;

export const assistantMemoryMessageSchema = z.object({
  messageId: messageIdSchema,
  role: z.enum(['user', 'assistant']),
  text: z.string()
});

export type AssistantMemoryMessage = z.infer<typeof assistantMemoryMessageSchema>;

export const assistantCompactionPlanSchema = z.object({
  memory: assistantMemorySchema.nullable(),
  characters: z.int(),
  messages: z.array(assistantMemoryMessageSchema)
});

export type AssistantCompactionPlan = z.infer<typeof assistantCompactionPlanSchema>;

/** An absent result means the tool call is retained but has not completed. */
export const assistantToolReceiptSchema = z.object({
  input: z.json(),
  result: z.json().optional()
});

export type AssistantToolReceipt = z.infer<typeof assistantToolReceiptSchema>;
