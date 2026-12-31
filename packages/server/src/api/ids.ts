import { z } from 'zod';

const positiveId = () => z.bigint().min(1n).max(9223372036854775807n);

export const projectIdSchema = positiveId().brand<'ProjectId'>();

export type ProjectId = z.infer<typeof projectIdSchema>;

export const sourceIdSchema = positiveId().brand<'SourceId'>();

export type SourceId = z.infer<typeof sourceIdSchema>;

export const noteIdSchema = positiveId().brand<'NoteId'>();

export type NoteId = z.infer<typeof noteIdSchema>;

export const messageIdSchema = positiveId().brand<'MessageId'>();

export type MessageId = z.infer<typeof messageIdSchema>;

export const partIdSchema = positiveId().brand<'PartId'>();

export type PartId = z.infer<typeof partIdSchema>;

export const versionIdSchema = positiveId().brand<'VersionId'>();

export type VersionId = z.infer<typeof versionIdSchema>;

export const contentSnapshotIdSchema = positiveId().brand<'ContentSnapshotId'>();

export type ContentSnapshotId = z.infer<typeof contentSnapshotIdSchema>;

export const recordingIdSchema = positiveId().brand<'RecordingId'>();

export type RecordingId = z.infer<typeof recordingIdSchema>;

export const shortIdSchema = positiveId().brand<'ShortId'>();

export type ShortId = z.infer<typeof shortIdSchema>;

export type ChunkId = bigint & z.$brand<'ChunkId'>;

export const materialIdSchema = positiveId().brand<'MaterialId'>();

export type MaterialId = z.infer<typeof materialIdSchema>;

export const materialVersionIdSchema = positiveId().brand<'MaterialVersionId'>();

export type MaterialVersionId = z.infer<typeof materialVersionIdSchema>;

export const quizAttemptIdSchema = positiveId().brand<'QuizAttemptId'>();

export type QuizAttemptId = z.infer<typeof quizAttemptIdSchema>;

export const quizQuestionIdSchema = positiveId().brand<'QuizQuestionId'>();

export type QuizQuestionId = z.infer<typeof quizQuestionIdSchema>;

export const quizChoiceIdSchema = positiveId().brand<'QuizChoiceId'>();

export type QuizChoiceId = z.infer<typeof quizChoiceIdSchema>;

export const materialCardIdSchema = positiveId().brand<'MaterialCardId'>();

export type MaterialCardId = z.infer<typeof materialCardIdSchema>;

export const pageIdSchema = positiveId().brand<'PageId'>();

export type PageId = z.infer<typeof pageIdSchema>;

export const pageVersionIdSchema = positiveId().brand<'PageVersionId'>();

export type PageVersionId = z.infer<typeof pageVersionIdSchema>;

export const pageAnnotationIdSchema = positiveId().brand<'PageAnnotationId'>();

export type PageAnnotationId = z.infer<typeof pageAnnotationIdSchema>;

export const quizOrderingItemIdSchema = positiveId().brand<'QuizOrderingItemId'>();

export type QuizOrderingItemId = z.infer<typeof quizOrderingItemIdSchema>;

export const matchingTermIdSchema = z.uuid().brand<'MatchingTermId'>();

export const matchingDefinitionIdSchema = z.uuid().brand<'MatchingDefinitionId'>();

export type MatchingDefinitionId = z.infer<typeof matchingDefinitionIdSchema>;

/** Assign distinct stable identities to both sides of a matching pair. */
export function identifyMatchingPair<T extends object>(pair: T) {
  return {
    ...pair,
    termId: matchingTermIdSchema.parse(crypto.randomUUID()),
    definitionId: matchingDefinitionIdSchema.parse(crypto.randomUUID())
  };
}
