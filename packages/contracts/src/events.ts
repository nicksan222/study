import { z } from 'zod';

import { errorKindSchema } from './errors.ts';
import {
  contentSnapshotIdSchema,
  materialIdSchema,
  materialVersionIdSchema,
  messageIdSchema,
  noteIdSchema,
  pageAnnotationIdSchema,
  pageIdSchema,
  pageVersionIdSchema,
  projectIdSchema,
  quizAttemptIdSchema,
  quizQuestionIdSchema,
  recordingIdSchema,
  sourceIdSchema,
  versionIdSchema
} from './ids.ts';
import { integrationImportIdSchema } from './integrations/entities/integration-import.entity.ts';
import { materialGenerationKindSchema } from './materials/entities/material-generation.entity.ts';
import { titleSnapshotSchema } from './notes/entities/title.entity.ts';
import {
  transformSuggestionFieldSchema,
  transformSuggestionLanguageSchema
} from './notes/dto/suggest-transform-field.dto.ts';

const requestIdSchema = z.string().min(1);

const envelope = {
  eventId: z.string(),
  causationId: z.string().nullable(),
  correlationId: z.string(),
  inputVersion: z.int().gt(0),
  depth: z.int().min(0)
};

export const sourceIndexedSchema = z.object({
  ...envelope,
  type: z.literal('SourceIndexed'),
  projectId: projectIdSchema.nullable(),
  sourceId: sourceIdSchema,
  documentId: contentSnapshotIdSchema
});

export const sourceDeletedSchema = z.object({
  ...envelope,
  type: z.literal('SourceDeleted'),
  sourceId: sourceIdSchema
});

export const sourceProjectChangedSchema = z.object({
  ...envelope,
  type: z.literal('SourceProjectChanged'),
  sourceId: sourceIdSchema
});

export const sourceProcessingFailedSchema = z.object({
  ...envelope,
  type: z.literal('SourceProcessingFailed'),
  sourceId: sourceIdSchema,
  requestId: requestIdSchema
});

export const sourceProcessingRequestedSchema = z.object({
  ...envelope,
  type: z.literal('SourceProcessingRequested'),
  sourceId: sourceIdSchema,
  requestId: requestIdSchema
});

export const sourceCorrectionRequestedSchema = z.object({
  ...envelope,
  type: z.literal('SourceCorrectionRequested'),
  sourceId: sourceIdSchema,
  requestId: requestIdSchema,
  documentId: contentSnapshotIdSchema,
  ordinal: z.int().min(0),
  before: z.string(),
  after: z.string()
});

const sourcePublicationRequestedSchema = z.discriminatedUnion('type', [
  sourceProcessingRequestedSchema,
  sourceCorrectionRequestedSchema
]);

const sourceHistoryPrunedSchema = z.object({
  ...envelope,
  type: z.literal('SourceHistoryPruned'),
  sourceId: sourceIdSchema,
  snapshotIds: z.array(contentSnapshotIdSchema)
});

export const pageGenerationRequestedSchema = z.object({
  ...envelope,
  type: z.literal('PageGenerationRequested'),
  requestId: requestIdSchema
});

const pageGenerationFailedSchema = z.object({
  ...envelope,
  type: z.literal('PageGenerationFailed'),
  requestId: z.string(),
  generationEventId: z.string(),
  errorKind: errorKindSchema
});

const pagePublishedSchema = z.object({
  ...envelope,
  type: z.literal('PagePublished'),
  versionId: pageVersionIdSchema
});

export const materialGenerationRequestedSchema = z.object({
  ...envelope,
  type: z.literal('MaterialGenerationRequested'),
  requestId: requestIdSchema,
  projectId: projectIdSchema.optional(),
  kind: materialGenerationKindSchema
});

export const materialGenerationFailedSchema = z.object({
  ...envelope,
  type: z.literal('MaterialGenerationFailed'),
  requestId: requestIdSchema,
  projectId: projectIdSchema.optional(),
  kind: materialGenerationKindSchema,
  generationEventId: z.string().min(1),
  errorKind: errorKindSchema
});

export const materialPublishedSchema = z.object({
  ...envelope,
  generationRequestId: requestIdSchema.optional(),
  type: z.literal('MaterialPublished'),
  materialId: materialIdSchema,
  materialVersionId: materialVersionIdSchema
});

const pageAnnotationChangedSchema = z.object({
  ...envelope,
  type: z.literal('PageAnnotationChanged'),
  annotationId: pageAnnotationIdSchema,
  pageId: pageIdSchema,
  revision: z.bigint().min(1n).max(9223372036854775807n)
});

export const noteGenerationRequestedSchema = z.object({
  ...envelope,
  type: z.literal('NoteGenerationRequested'),
  noteId: noteIdSchema,
  messageId: messageIdSchema,
  versionId: versionIdSchema,
  requestId: requestIdSchema,
  operation: z.enum(['reply', 'rewrite'])
});

export const materialHistoryPruneRequestedSchema = z.object({
  ...envelope,
  type: z.literal('MaterialHistoryPruneRequested'),
  operationId: z.string().min(1).max(200),
  attempt: z.int()
});

export const materialDeletionRequestedSchema = z.object({
  ...envelope,
  type: z.literal('MaterialDeletionRequested'),
  materialId: materialIdSchema,
  attempt: z.int()
});

export const noteDeletionRequestedSchema = z.object({
  ...envelope,
  type: z.literal('NoteDeletionRequested'),
  noteId: noteIdSchema,
  attempt: z.int()
});

export const noteQuestionRequestedSchema = z.object({
  ...envelope,
  type: z.literal('NoteQuestionRequested'),
  noteId: noteIdSchema,
  messageId: messageIdSchema,
  versionId: versionIdSchema
});

export const noteSectionTitleRequestedSchema = z.object({
  ...envelope,
  type: z.literal('NoteSectionTitleRequested'),
  noteId: noteIdSchema,
  messageId: messageIdSchema,
  versionId: versionIdSchema
});

export const noteTitleRequestedSchema = z.object({
  ...envelope,
  type: z.literal('NoteTitleRequested'),
  ...titleSnapshotSchema.shape
});

export const transformSuggestionRequestedSchema = z.object({
  ...envelope,
  type: z.literal('TransformSuggestionRequested'),
  noteId: noteIdSchema,
  contextRequestId: z.string(),
  field: transformSuggestionFieldSchema,
  language: transformSuggestionLanguageSchema
});

export const practiceSlotRequestedSchema = z.object({
  ...envelope,
  type: z.literal('PracticeSlotRequested'),
  slotId: z.uuid(),
  projectId: projectIdSchema,
  epoch: z.uuid(),
  generationAttempt: z.int().min(0).max(Number.MAX_SAFE_INTEGER).optional()
});

export const quizAnswerSubmittedSchema = z.object({
  ...envelope,
  type: z.literal('QuizAnswerSubmitted'),
  attemptId: quizAttemptIdSchema,
  questionId: quizQuestionIdSchema,
  answerHash: z.string().regex(/^[0-9a-f]{64}$/)
});

export const recordingPostRequestedSchema = z.object({
  ...envelope,
  type: z.literal('RecordingPostRequested'),
  requestId: requestIdSchema,
  recordingId: recordingIdSchema,
  noteId: noteIdSchema,
  projectId: projectIdSchema.nullable()
});

export const integrationImportRequestedSchema = z.object({
  ...envelope,
  type: z.literal('IntegrationImportRequested'),
  importId: integrationImportIdSchema,
  attempt: z.int().gt(0)
});

export const workflowEventSchema = z.discriminatedUnion('type', [
  integrationImportRequestedSchema,
  sourceHistoryPrunedSchema,
  pageGenerationRequestedSchema,
  pageGenerationFailedSchema,
  pagePublishedSchema,
  materialHistoryPruneRequestedSchema,
  materialDeletionRequestedSchema,
  noteDeletionRequestedSchema,
  recordingPostRequestedSchema,
  sourceProcessingRequestedSchema,
  sourceCorrectionRequestedSchema,
  sourceIndexedSchema,
  sourceDeletedSchema,
  sourceProjectChangedSchema,
  sourceProcessingFailedSchema,
  materialPublishedSchema,
  pageAnnotationChangedSchema,
  materialGenerationRequestedSchema,
  materialGenerationFailedSchema,
  noteGenerationRequestedSchema,
  noteTitleRequestedSchema,
  transformSuggestionRequestedSchema,
  noteQuestionRequestedSchema,
  noteSectionTitleRequestedSchema,
  quizAnswerSubmittedSchema,
  practiceSlotRequestedSchema
]);

export type SourcePublicationRequested = z.infer<typeof sourcePublicationRequestedSchema>;

export type QuizAnswerSubmitted = z.infer<typeof quizAnswerSubmittedSchema>;

export type NoteGenerationRequested = z.infer<typeof noteGenerationRequestedSchema>;

export type TransformSuggestionRequested = z.infer<typeof transformSuggestionRequestedSchema>;

export type WorkflowEvent = z.infer<typeof workflowEventSchema>;

export type WorkflowEventType = WorkflowEvent['type'];
