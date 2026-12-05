import { z } from 'zod';

import { messageRoleSchema } from '../notes/entities/note-context.entity.ts';

/** Names persisted in the live progress of Assistant replies. */
export const assistantAgentNames = {
  assistant: 'notes.assistant',
  notebook: 'notes.note-assistant',
  compaction: 'notes.assistant-compaction'
} as const;

const modelMessageSchema = z.object({ role: messageRoleSchema, content: z.string() });

export const replyInputSchema = z.object({ messages: z.array(modelMessageSchema) });

export const replyOutputSchema = z.string();
