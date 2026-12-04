import { z } from 'zod';

import {
  contentSnapshotIdSchema,
  messageIdSchema,
  noteIdSchema,
  pageIdSchema,
  partIdSchema,
  versionIdSchema
} from '../../ids.ts';
import { contentRangeSchema, documentInputSchema } from '../../inputs.ts';
import {
  anchorSchema,
  blockContentSchema,
  blockIdSchema,
  documentSchema
} from '../../sources/entities/document.entity.ts';

export const messageRoleSchema = z.enum(['assistant', 'user']);

export type MessageRole = z.infer<typeof messageRoleSchema>;

export const noteMessageSnapshotSchema = z.object({
  messageId: messageIdSchema,
  versionId: versionIdSchema,
  role: messageRoleSchema,
  text: z.string()
});

export type NoteMessageSnapshot = z.infer<typeof noteMessageSnapshotSchema>;

/** A selection pins an authored version or an exact completed source extraction. */
export const selectionReferenceSchema = documentInputSchema;

export type SelectionReference = z.infer<typeof selectionReferenceSchema>;

export const selectionRangeSchema = contentRangeSchema;

export type SelectionRange = z.infer<typeof selectionRangeSchema>;

export const noteSelectionTargetSchema = z.object({
  input: selectionReferenceSchema,
  scope: z.union([
    z.object({ kind: z.literal('document') }),
    z.object({ kind: z.literal('blocks'), blockIds: z.array(blockIdSchema).min(1).max(200) }),
    z.object({ kind: z.literal('ranges'), ranges: z.array(selectionRangeSchema).min(1).max(200) })
  ])
});

export type NoteSelectionTarget = z.infer<typeof noteSelectionTargetSchema>;

export const selectionTargetsSchema = z.array(noteSelectionTargetSchema).max(20);

export const noteSelectionSchema = z.object({
  revision: z.bigint(),
  targets: selectionTargetsSchema
});

export type NoteSelection = z.infer<typeof noteSelectionSchema>;

export const runPreferencesSchema = z.object({
  language: z.enum(['english', 'italian']).optional(),
  detail: z.enum(['brief', 'balanced', 'detailed']).optional()
});

export type RunPreferences = z.infer<typeof runPreferencesSchema>;

/** Persisted owner intent, not a client-supplied capture option. */
export const noteContextIntentSchema = z.object({
  noteId: noteIdSchema,
  additionalNoteIds: z.array(noteIdSchema).min(1).optional(),
  threadRoot: partIdSchema.optional(),
  throughMessageId: messageIdSchema.optional(),
  intentKey: z.string().min(1).max(200),
  instruction: z.string().max(100000),
  preferences: runPreferencesSchema,
  /** Digest of the complete normalized atomic Ask input. */
  askDigest: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional()
});

export type NoteContextIntent = z.infer<typeof noteContextIntentSchema>;

export const resolvedSelectionSchema = z.object({
  ...noteSelectionTargetSchema.shape,
  snapshotId: contentSnapshotIdSchema,
  pageId: pageIdSchema.nullable(),
  name: z.string(),
  document: documentSchema.optional(),
  excerpts: z.array(
    z.object({
      blockId: blockIdSchema,
      blockOrdinal: z.int(),
      start: z.int(),
      end: z.int(),
      text: z.string(),
      anchor: anchorSchema,
      content: blockContentSchema.optional()
    })
  )
});

export type ResolvedSelection = z.infer<typeof resolvedSelectionSchema>;

export const runSelectionContextSchema = z.object({
  requestId: z.string(),
  ...noteContextIntentSchema.shape,
  selectionRevision: z.bigint(),
  includedNotes: z
    .array(
      z.object({
        noteId: noteIdSchema,
        title: z.string().nullable(),
        selectionRevision: z.bigint()
      })
    )
    .optional(),
  inputs: z.array(resolvedSelectionSchema),
  messages: z.array(noteMessageSnapshotSchema),
  excludedMessages: z.int()
});

export type RunSelectionContext = z.infer<typeof runSelectionContextSchema>;
