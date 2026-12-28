import { z } from 'zod';

import { integrationImportIdSchema } from '#integrations/api';
import { materialGenerationKindSchema } from '#materials/api';
import {
  transformSuggestionFieldSchema,
  transformSuggestionLanguageSchema,
  titleSnapshotSchema
} from '#notes/api';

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
  shortIdSchema,
  sourceIdSchema,
  versionIdSchema
} from './ids.ts';

const requestIdSchema = z.string().min(1);

const envelope = {
  eventId: z.string(),
  causationId: z.string().nullable(),
  correlationId: z.string(),
  inputVersion: z.int().gt(0),
  depth: z.int().min(0)
};

const sourceIndexedSchema = z.object({
  ...envelope,
  type: z.literal('SourceIndexed'),
  projectId: projectIdSchema.nullable(),
  sourceId: sourceIdSchema,
  documentId: contentSnapshotIdSchema
});

const sourceDeletedSchema = z.object({
  ...envelope,
  type: z.literal('SourceDeleted'),
  sourceId: sourceIdSchema
});

const sourceProjectChangedSchema = z.object({
  ...envelope,
  type: z.literal('SourceProjectChanged'),
  sourceId: sourceIdSchema
});

const sourceProcessingFailedSchema = z.object({
  ...envelope,
  type: z.literal('SourceProcessingFailed'),
  sourceId: sourceIdSchema,
  requestId: requestIdSchema
});

const sourceProcessingRequestedSchema = z.object({
  ...envelope,
  type: z.literal('SourceProcessingRequested'),
  sourceId: sourceIdSchema,
  requestId: requestIdSchema
});

const sourceCorrectionRequestedSchema = z.object({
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

const pageGenerationRequestedSchema = z.object({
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

const materialGenerationRequestedSchema = z.object({
  ...envelope,
  type: z.literal('MaterialGenerationRequested'),
  requestId: requestIdSchema,
  projectId: projectIdSchema.optional(),
  kind: materialGenerationKindSchema
});

const materialGenerationFailedSchema = z.object({
  ...envelope,
  type: z.literal('MaterialGenerationFailed'),
  requestId: requestIdSchema,
  projectId: projectIdSchema.optional(),
  kind: materialGenerationKindSchema,
  generationEventId: z.string().min(1),
  errorKind: errorKindSchema
});

const materialPublishedSchema = z.object({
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

const noteGenerationRequestedSchema = z.object({
  ...envelope,
  type: z.literal('NoteGenerationRequested'),
  noteId: noteIdSchema,
  messageId: messageIdSchema,
  versionId: versionIdSchema,
  requestId: requestIdSchema,
  operation: z.enum(['reply', 'rewrite'])
});

const materialHistoryPruneRequestedSchema = z.object({
  ...envelope,
  type: z.literal('MaterialHistoryPruneRequested'),
  operationId: z.string().min(1).max(200),
  attempt: z.int()
});

const materialDeletionRequestedSchema = z.object({
  ...envelope,
  type: z.literal('MaterialDeletionRequested'),
  materialId: materialIdSchema,
  attempt: z.int()
});

const noteDeletionRequestedSchema = z.object({
  ...envelope,
  type: z.literal('NoteDeletionRequested'),
  noteId: noteIdSchema,
  attempt: z.int()
});

const noteQuestionRequestedSchema = z.object({
  ...envelope,
  type: z.literal('NoteQuestionRequested'),
  noteId: noteIdSchema,
  messageId: messageIdSchema,
  versionId: versionIdSchema
});

const noteSectionTitleRequestedSchema = z.object({
  ...envelope,
  type: z.literal('NoteSectionTitleRequested'),
  noteId: noteIdSchema,
  messageId: messageIdSchema,
  versionId: versionIdSchema
});

const noteTitleRequestedSchema = z.object({
  ...envelope,
  type: z.literal('NoteTitleRequested'),
  ...titleSnapshotSchema.shape
});

const transformSuggestionRequestedSchema = z.object({
  ...envelope,
  type: z.literal('TransformSuggestionRequested'),
  noteId: noteIdSchema,
  contextRequestId: z.string(),
  field: transformSuggestionFieldSchema,
  language: transformSuggestionLanguageSchema
});

const practiceSlotRequestedSchema = z.object({
  ...envelope,
  type: z.literal('PracticeSlotRequested'),
  slotId: z.uuid(),
  projectId: projectIdSchema,
  epoch: z.uuid(),
  generationAttempt: z.int().min(0).max(Number.MAX_SAFE_INTEGER)
});

const quizAnswerSubmittedSchema = z.object({
  ...envelope,
  type: z.literal('QuizAnswerSubmitted'),
  attemptId: quizAttemptIdSchema,
  questionId: quizQuestionIdSchema,
  answerHash: z.string().regex(/^[0-9a-f]{64}$/)
});

const recordingPostRequestedSchema = z.object({
  ...envelope,
  type: z.literal('RecordingPostRequested'),
  requestId: requestIdSchema,
  recordingId: recordingIdSchema,
  noteId: noteIdSchema,
  projectId: projectIdSchema.nullable()
});

const integrationImportRequestedSchema = z.object({
  ...envelope,
  type: z.literal('IntegrationImportRequested'),
  importId: integrationImportIdSchema,
  attempt: z.int().gt(0)
});

const shortsRequestedSchema = z.object({
  ...envelope,
  type: z.literal('ShortsRequested'),
  requestId: requestIdSchema
});

const shortRenderRequestedSchema = z.object({
  ...envelope,
  type: z.literal('ShortRenderRequested'),
  requestId: requestIdSchema,
  shortId: shortIdSchema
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
  practiceSlotRequestedSchema,
  shortsRequestedSchema,
  shortRenderRequestedSchema
]);

export type SourcePublicationRequested = z.infer<typeof sourcePublicationRequestedSchema>;

export type QuizAnswerSubmitted = z.infer<typeof quizAnswerSubmittedSchema>;

export type WorkflowEvent = z.infer<typeof workflowEventSchema>;

export type WorkflowEventType = WorkflowEvent['type'];
