import { z } from 'zod';

import {
  messageIdSchema,
  noteIdSchema,
  partIdSchema,
  sourceIdSchema,
  versionIdSchema
} from '../../api/ids.ts';
import { conversionStrategyIdSchema } from '../../sources/entities/conversion-strategy.entity.ts';
import { captureKeySchema, messageDescriptionSchema } from '../entities/chat-message.entity.ts';
import { messageFormatSchema } from '../entities/note-mode.entity.ts';

export const messageIdInputSchema = z.object({ id: messageIdSchema });

export type MessageIdInput = z.infer<typeof messageIdInputSchema>;

export const postMessageInputSchema = z.object({
  format: messageFormatSchema.optional(),
  captureKey: captureKeySchema.optional(),
  noteId: noteIdSchema,
  threadRoot: partIdSchema.optional(),
  requestReply: z.boolean().optional(),
  text: z.string(),
  sourceIds: z.array(sourceIdSchema).optional()
});

export type PostMessageInput = z.infer<typeof postMessageInputSchema>;

export const editMessageInputSchema = z.object({
  expectedActiveVersionId: versionIdSchema.optional(),
  messageId: messageIdSchema,
  text: z.string()
});

export type EditMessageInput = z.infer<typeof editMessageInputSchema>;

export const updateMessageDescriptionInputSchema = z.object({
  messageId: messageIdSchema,
  description: messageDescriptionSchema.nullable(),
  expectedDescription: messageDescriptionSchema.nullable()
});

export type UpdateMessageDescriptionInput = z.infer<typeof updateMessageDescriptionInputSchema>;

export const setActiveVersionInputSchema = z.object({
  messageId: messageIdSchema,
  versionId: versionIdSchema
});

export type SetActiveVersionInput = z.infer<typeof setActiveVersionInputSchema>;

export const questionVersionInputSchema = z.object({
  messageId: messageIdSchema,
  expectedActiveVersionId: versionIdSchema
});

export type QuestionVersionInput = z.infer<typeof questionVersionInputSchema>;

export const setMessageKindInputSchema = z.object({
  ...questionVersionInputSchema.shape,
  kind: z.enum(['note', 'question'])
});

export type SetMessageKindInput = z.infer<typeof setMessageKindInputSchema>;

export const questionInputSchema = z.object({ text: z.string() });

export type QuestionInput = z.infer<typeof questionInputSchema>;

export const convertMessageInputSchema = z.object({
  messageId: messageIdSchema,
  expectedActiveVersionId: versionIdSchema,
  strategyId: conversionStrategyIdSchema
});

export type ConvertMessageInput = z.infer<typeof convertMessageInputSchema>;

export const rewriteOriginSchema = z.enum(['improve', 'summarize', 'instruction']);

export const rewriteMessageInputSchema = z.object({
  messageId: messageIdSchema,
  origin: rewriteOriginSchema,
  instruction: z.string().max(4000).optional()
});

export type RewriteMessageInput = z.infer<typeof rewriteMessageInputSchema>;

export const reanswerInputSchema = z.object({ messageId: messageIdSchema });

export type ReanswerInput = z.infer<typeof reanswerInputSchema>;

export const replyVersionInputSchema = z.object({
  noteId: noteIdSchema,
  messageId: messageIdSchema,
  versionId: versionIdSchema
});

export type ReplyVersionInput = z.infer<typeof replyVersionInputSchema>;
