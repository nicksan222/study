import { z } from 'zod';

import {
  contentSnapshotIdSchema,
  messageIdSchema,
  noteIdSchema,
  partIdSchema,
  projectIdSchema,
  sourceIdSchema,
  versionIdSchema
} from '../../ids.ts';
import { messageConversionSchema } from './message-conversion.entity.ts';
import { noteMessageSnapshotSchema, runSelectionContextSchema } from './note-context.entity.ts';

export const replyRequestSchema = z.object({
  requestId: z.string(),
  noteId: noteIdSchema,
  messageId: messageIdSchema,
  versionId: versionIdSchema
});

export type ReplyRequest = z.infer<typeof replyRequestSchema>;

export const askResultSchema = z.object({
  ...replyRequestSchema.shape,
  userMessageId: messageIdSchema,
  userVersionId: versionIdSchema
});

export type AskResult = z.infer<typeof askResultSchema>;

/** Exact provenance only; private input remains behind inspectNoteContext. */
export const replyVersionSchema = z.union([
  z.object({ state: z.literal('manual') }),
  z.object({ state: z.literal('unavailable'), requestId: z.string().nullable() }),
  z.object({ state: z.literal('retired'), requestId: z.string() }),
  z.object({ state: z.literal('available'), requestId: z.string() })
]);

export type ReplyVersion = z.infer<typeof replyVersionSchema>;

export const pendingReplyAttachmentSchema = z.object({
  messageId: messageIdSchema,
  partId: partIdSchema,
  sourceId: sourceIdSchema,
  projectId: projectIdSchema.nullable(),
  sourceName: z.string(),
  inputRevision: z.bigint(),
  requestId: z.string()
});

export type PendingReplyAttachment = z.infer<typeof pendingReplyAttachmentSchema>;

export const replyGenerationSchema = z
  .object({
    origin: z.enum(['answer', 'improve', 'summarize', 'instruction', 'convert']),
    conversion: messageConversionSchema.optional(),
    instruction: z.string().nullable(),
    questionVersionId: versionIdSchema.optional()
  })
  .refine(
    (generation) =>
      (generation.origin === 'convert') === (generation.conversion !== undefined) &&
      (generation.questionVersionId === undefined || generation.origin === 'answer')
  );

export type ReplyGeneration = z.infer<typeof replyGenerationSchema>;

export const replySnapshotSchema = z
  .object({
    ...replyRequestSchema.shape,
    contextRevision: z.bigint(),
    context: runSelectionContextSchema.optional(),
    historyBoundary: z
      .object({
        includedMessages: z.int(),
        excludedMessages: z.int(),
        reason: z.literal('note-boundary')
      })
      .optional(),
    generation: replyGenerationSchema.optional(),
    pendingAttachments: z.array(pendingReplyAttachmentSchema).optional(),
    messages: z.array(
      z.object({
        ...noteMessageSnapshotSchema.shape,
        attachments: z.array(
          z.object({
            partId: partIdSchema,
            sourceId: sourceIdSchema,
            sourceName: z.string(),
            revision: z.bigint().gt(0n),
            snapshotId: contentSnapshotIdSchema,
            projectId: projectIdSchema.nullable()
          })
        )
      })
    )
  })
  .refine((snapshot) => {
    const conversion = snapshot.generation?.conversion;

    return (
      !conversion ||
      snapshot.messages.some(
        (message) =>
          message.messageId === snapshot.messageId &&
          message.versionId === conversion.baseVersionId &&
          message.role === 'user'
      )
    );
  });

export type ReplySnapshot = z.infer<typeof replySnapshotSchema>;
