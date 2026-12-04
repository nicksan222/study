import { z } from 'zod';

import { contentSnapshotIdSchema, noteIdSchema, partIdSchema, sourceIdSchema } from '../../ids.ts';
import {
  messageRoleSchema,
  runPreferencesSchema,
  selectionRangeSchema,
  selectionReferenceSchema
} from '../entities/note-context.entity.ts';
import { rewriteOriginSchema } from './message-inputs.dto.ts';

export const replyRequestInputSchema = z.object({
  noteId: noteIdSchema,
  threadRoot: partIdSchema.optional(),
  intentKey: z.string().min(1).max(200).optional(),
  instruction: z.string().max(100000).optional(),
  preferences: runPreferencesSchema.optional()
});

export type ReplyRequestInput = z.infer<typeof replyRequestInputSchema>;

export const askInputSchema = z.object({
  noteId: noteIdSchema,
  threadRoot: partIdSchema.optional(),
  intentKey: z.string().min(1).max(200),
  expectedSelectionRevision: z.bigint(),
  text: z.string(),
  sourceIds: z.array(sourceIdSchema).optional(),
  instruction: z.string().max(100000).optional(),
  preferences: runPreferencesSchema.optional()
});

export type AskInput = z.infer<typeof askInputSchema>;

export const replySnapshotInputSchema = z.object({ requestId: z.string() });

export type ReplySnapshotInput = z.infer<typeof replySnapshotInputSchema>;

export const publishReplyInputSchema = z.object({
  requestId: z.string(),
  text: z.string(),
  citations: z.array(
    z.object({
      marker: z.number(),
      sourceId: sourceIdSchema.nullable(),
      input: selectionReferenceSchema,
      selectedRange: selectionRangeSchema.optional(),
      documentId: contentSnapshotIdSchema,
      blockOrdinal: z.number(),
      quote: z.string()
    })
  )
});

export type PublishReplyInput = z.infer<typeof publishReplyInputSchema>;

export const rewriteAgentInputSchema = z.object({
  messages: z.array(z.object({ role: messageRoleSchema, content: z.string() })),
  origin: rewriteOriginSchema,
  instruction: z.string().nullable(),
  preferences: runPreferencesSchema.optional()
});

export type RewriteAgentInput = z.infer<typeof rewriteAgentInputSchema>;

export const titleSnapshotInputSchema = z.object({
  requestId: z.string(),
  eventId: z.string().optional()
});

export type TitleSnapshotInput = z.infer<typeof titleSnapshotInputSchema>;

export const publishTitleInputSchema = z.object({ requestId: z.string(), title: z.string() });

export type PublishTitleInput = z.infer<typeof publishTitleInputSchema>;
