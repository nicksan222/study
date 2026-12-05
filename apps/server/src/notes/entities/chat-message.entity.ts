import { z } from 'zod';

import {
  contentSnapshotIdSchema,
  messageIdSchema,
  noteIdSchema,
  partIdSchema,
  recordingIdSchema,
  sourceIdSchema,
  versionIdSchema
} from '../../api/ids.ts';
import { anchorSchema, blockIdSchema } from '../../sources/entities/document.entity.ts';
import { sourceKindSchema } from '../../sources/support/sniff.shared.ts';
import { messageRoleSchema, selectionReferenceSchema } from './note-context.entity.ts';
import { messageFormatSchema } from './note-mode.entity.ts';

const versionStatusSchema = z.enum(['complete', 'pending', 'writing', 'failed']);

const versionOriginSchema = z.enum([
  'answer',
  'edited',
  'convert',
  'improve',
  'instruction',
  'summarize',
  'typed'
]);

const messageCitationSchema = z.object({
  origin: z.literal('agent').optional(),
  precision: z.enum(['exact', 'approximate', 'unavailable']).optional(),
  evidence: z
    .union([
      z.object({
        availability: z.literal('available'),
        precision: z.enum(['exact', 'approximate']),
        excerpt: z.string(),
        snapshotId: contentSnapshotIdSchema
      }),
      z.object({
        availability: z.literal('unavailable'),
        precision: z.literal('unavailable'),
        reason: z.literal('captured_input_unavailable')
      })
    ])
    .optional(),
  support: z.object({ state: z.literal('unassessed') }).optional(),
  marker: z.number(),
  sourceId: sourceIdSchema.nullable(),
  input: selectionReferenceSchema.nullable().optional(),
  documentId: contentSnapshotIdSchema.nullable().optional(),
  blockId: blockIdSchema.nullable().optional(),
  rangeStart: z.int().nullable().optional(),
  rangeEnd: z.int().nullable().optional(),
  sourceName: z.string(),
  anchor: anchorSchema,
  quote: z.string()
});

export type MessageCitation = z.infer<typeof messageCitationSchema>;

const messageVersionSchema = z.object({
  id: versionIdSchema,
  number: z.bigint(),
  origin: versionOriginSchema,
  status: versionStatusSchema,
  generationRequestId: z.string().optional(),
  text: z.string(),
  basedOn: versionIdSchema.nullable(),
  instruction: z.string().nullable(),
  createdAt: z.bigint()
});

export type MessageVersion = z.infer<typeof messageVersionSchema>;

const messagePartSchema = z.object({
  id: partIdSchema,
  sourceId: sourceIdSchema.nullable(),
  sourceName: z.string(),
  sourceKind: sourceKindSchema
});

export const captureKeySchema = z.string().min(1).max(200);

export const messageDescriptionSchema = z.string().max(240);

const sectionTitleTextSchema = z.string().min(1).max(80);

const sectionTitleSchema = z.object({
  versionId: versionIdSchema,
  title: sectionTitleTextSchema
});

const questionKindSchema = z.enum(['note', 'question', 'undetermined']);

export type QuestionKind = z.infer<typeof questionKindSchema>;

export const questionClassificationSchema = z.object({ kind: questionKindSchema });

export type QuestionClassification = z.infer<typeof questionClassificationSchema>;

export const chatMessageSchema = z.object({
  sectionTitle: sectionTitleSchema.optional(),
  question: z
    .object({
      kind: questionKindSchema,
      origin: z.enum(['automatic', 'manual']),
      versionId: versionIdSchema,
      answerMessageId: messageIdSchema.optional(),
      answerVersionId: versionIdSchema.optional(),
      answerRequestId: z.string().optional(),
      answerArchived: z.boolean().optional()
    })
    .optional(),
  format: messageFormatSchema.optional(),
  description: messageDescriptionSchema.nullable().optional(),
  captureKey: captureKeySchema.nullable().optional(),
  id: messageIdSchema,
  noteId: noteIdSchema,
  role: messageRoleSchema,
  threadRoot: partIdSchema.nullable(),
  replyTo: messageIdSchema.nullable(),
  activeVersionId: versionIdSchema.nullable(),
  recordingId: recordingIdSchema.nullable(),
  recordingMs: z.bigint().nullable(),
  recordedIn: sourceIdSchema.nullable(),
  createdAt: z.bigint(),
  versions: z.array(messageVersionSchema),
  parts: z.array(messagePartSchema),
  citations: z.array(messageCitationSchema)
});

export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const messageVersionCitationsSchema = z.object({
  noteId: noteIdSchema,
  messageId: messageIdSchema,
  versionId: versionIdSchema,
  citations: z.array(messageCitationSchema)
});

export type MessageVersionCitations = z.infer<typeof messageVersionCitationsSchema>;
