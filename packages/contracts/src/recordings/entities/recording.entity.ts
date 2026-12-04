import { z } from 'zod';

import { messageIdSchema, noteIdSchema, recordingIdSchema, sourceIdSchema } from '../../ids.ts';

export const recordingSchema = z.object({
  id: recordingIdSchema,
  noteId: noteIdSchema,
  startedAt: z.bigint(),
  updatedAt: z.bigint()
});

export type Recording = z.infer<typeof recordingSchema>;

export const recordingViewSchema = recordingSchema.extend({ samples: z.bigint() });

export type RecordingView = z.infer<typeof recordingViewSchema>;

export const recordingPostSchema = z.object({
  requestId: z.string().min(1),
  recordingId: recordingIdSchema,
  noteId: noteIdSchema,
  sourceId: sourceIdSchema.nullable(),
  messageId: messageIdSchema.nullable()
});

export type RecordingPost = z.infer<typeof recordingPostSchema>;
