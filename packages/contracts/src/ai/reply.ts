import { z } from 'zod';

import { messageRoleSchema } from '../notes/entities/note-context.entity.ts';

const modelMessageSchema = z.object({ role: messageRoleSchema, content: z.string() });

export const replyInputSchema = z.object({ messages: z.array(modelMessageSchema) });

export const replyOutputSchema = z.string();
