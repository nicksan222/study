import { z } from 'zod';

import { noteIdSchema } from '../../api/ids.ts';
import { assistantChatSchema } from '../entities/assistant.entity.ts';

export const assistantChatsInputSchema = z.object({
  limit: z.int().min(1).max(100),
  before: noteIdSchema.optional()
});

export type AssistantChatsInput = z.infer<typeof assistantChatsInputSchema>;

export const assistantChatsSchema = z.object({
  items: z.array(assistantChatSchema),
  next: noteIdSchema.nullable()
});

export type AssistantChats = z.infer<typeof assistantChatsSchema>;
