import { z } from 'zod';

import { messageIdSchema, noteIdSchema, partIdSchema } from '../../api/ids.ts';
import { chatMessageSchema } from '../entities/chat-message.entity.ts';

export const threadInputSchema = z.object({
  noteId: noteIdSchema,
  threadRoot: partIdSchema.optional(),
  limit: z.int().min(1).max(100),
  before: messageIdSchema.optional()
});

export type ThreadInput = z.infer<typeof threadInputSchema>;

export const threadPageSchema = z.object({
  items: z.array(chatMessageSchema),
  next: messageIdSchema.nullable()
});

export type ThreadPage = z.infer<typeof threadPageSchema>;
