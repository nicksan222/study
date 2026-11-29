import { Schema } from 'effect';

import { errorKindSchema, failureSchema } from '../errors.ts';
import {
  materialCardIdSchema,
  materialIdSchema,
  materialVersionIdSchema,
  projectIdSchema,
  quizAttemptIdSchema,
  quizQuestionIdSchema
} from '../ids.ts';
import { contentInputSchema } from '../inputs.ts';
import { allDependencies, dependency, endpointGroup, liveQuery, mutation } from '../protocol.ts';
import { quizSettingsSchema } from '../settings/schemas.ts';
import {
  cardReviewSchema,
  cardScheduleSchema,
  flashcardSnapshotSchema,
  learningIdSchema,
  learningRatingSchema,
  learningTimeSchema,
  quizAnswerSchema,
  quizAttemptCompletedSchema,
  quizAttemptInProgressSchema,
  quizAttemptRowSchema,
  quizAttemptSchema
} from './schemas.ts';

const limit = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 }));

export const attemptInputSchema = Schema.Struct({ attemptId: quizAttemptIdSchema });

export const cardInputSchema = Schema.Struct({
  versionId: materialVersionIdSchema,
  cardId: materialCardIdSchema
});

export const answerQuestionInputSchema = Schema.Struct({
  ...attemptInputSchema.fields,
  questionId: quizQuestionIdSchema,
  answer: quizAnswerSchema
});

export const gradeResponseInputSchema = Schema.Struct({
  ...attemptInputSchema.fields,
  questionId: quizQuestionIdSchema,
  score: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
  feedback: Schema.NullOr(Schema.String.check(Schema.isMaxLength(100000)))
});

export const startQuizInputSchema = Schema.Struct({
  versionId: materialVersionIdSchema,
  configuration: Schema.optional(quizSettingsSchema)
});

export const reviewCardInputSchema = Schema.Struct({
  ...cardInputSchema.fields,
  rating: learningRatingSchema
});

export const dueCardsInputSchema = Schema.Struct({
  projectId: projectIdSchema,
  before: Schema.optional(learningTimeSchema),
  limit,
  cursor: Schema.optional(Schema.Struct({ due: learningTimeSchema, cardId: materialCardIdSchema }))
});

export const studySummaryInputSchema = Schema.Struct({ projectId: projectIdSchema });

/** What a subject's overview says about studying it: cards due today, recency and a retry. */
export const studySummarySchema = Schema.Struct({
  dueToday: Schema.Int,
  lastStudiedAt: Schema.NullOr(learningTimeSchema),
  retry: Schema.NullOr(Schema.Struct({ materialId: materialIdSchema, title: Schema.String }))
});

export const attemptsInputSchema = Schema.Struct({
  projectId: Schema.optional(projectIdSchema),
  materialId: Schema.optional(materialIdSchema),
  cursor: Schema.optional(quizAttemptIdSchema),
  limit
});

export const reviewHistoryInputSchema = Schema.Struct({
  ...cardInputSchema.fields,
  cursor: Schema.optional(learningIdSchema),
  limit
});

export const cardSchema = Schema.Struct({
  snapshot: flashcardSnapshotSchema,
  schedule: Schema.NullOr(cardScheduleSchema)
});

export const reviewedCardSchema = Schema.Struct({
  snapshot: flashcardSnapshotSchema,
  schedule: cardScheduleSchema,
  review: cardReviewSchema
});

export const dueCardSchema = Schema.Struct({ ...cardSchema.fields, due: Schema.BigInt });

const dueCardsPageSchema = Schema.Struct({
  items: Schema.Array(dueCardSchema),
  nextCursor: Schema.NullOr(Schema.Struct({ due: Schema.BigInt, cardId: materialCardIdSchema }))
});

export const materialProgressInputSchema = Schema.Struct({
  materialIds: Schema.mutable(Schema.Array(materialIdSchema)).check(Schema.isMaxLength(100))
});

/** Learner progress shown beside a practice material: its size, last score and due cards. */
export const materialProgressSchema = Schema.Struct({
  materialId: materialIdSchema,
  items: Schema.Number,
  lastAttempt: Schema.NullOr(Schema.Struct({ correct: Schema.Number, total: Schema.Number })),
  dueCards: Schema.Number
});

export const attemptSummarySchema = Schema.Struct({
  attempt: quizAttemptRowSchema,
  materialId: materialIdSchema
});

const attemptsPageSchema = Schema.Struct({
  items: Schema.Array(attemptSummarySchema),
  nextCursor: Schema.NullOr(quizAttemptIdSchema)
});

export const reviewHistoryItemSchema = Schema.Struct({
  review: cardReviewSchema,
  snapshot: flashcardSnapshotSchema
});

const reviewHistoryPageSchema = Schema.Struct({
  items: Schema.Array(reviewHistoryItemSchema),
  nextCursor: Schema.NullOr(learningIdSchema)
});

export const gradingSnapshotSchema = Schema.Struct({
  attemptId: quizAttemptIdSchema,
  questionId: quizQuestionIdSchema,
  versionId: materialVersionIdSchema,
  materialId: materialIdSchema,
  prompt: Schema.String,
  referenceAnswer: Schema.String,
  learnerAnswer: Schema.String
});

export const publishGradeInputSchema = Schema.Struct({
  ...gradeResponseInputSchema.fields,
  expectedAnswerHash: Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/))
});

export const practiceSlotSchema = Schema.Struct({
  slotId: Schema.String.check(Schema.isUUID()),
  projectId: projectIdSchema,
  epoch: Schema.String.check(Schema.isUUID()),
  ordinal: Schema.BigInt,
  kind: Schema.Literals(['choice', 'open']),
  status: Schema.Literals(['pending', 'ready', 'answered', 'cancelled', 'failed']),
  generationAttempt: Schema.BigInt,
  failureKind: Schema.NullOr(errorKindSchema),
  inputs: Schema.mutable(Schema.Array(contentInputSchema)),
  versionId: Schema.NullOr(materialVersionIdSchema),
  attemptId: Schema.NullOr(quizAttemptIdSchema)
});

export const practiceInputSchema = Schema.Struct({ projectId: projectIdSchema });

export const startPracticeInputSchema = Schema.Struct({
  projectId: projectIdSchema,
  inputs: Schema.mutable(Schema.Array(contentInputSchema)).check(Schema.isBetweenLength(1, 20))
});

export const answerPracticeQuestionInputSchema = Schema.Struct({
  slotId: Schema.String.check(Schema.isUUID()),
  answer: quizAnswerSchema
});

export const retryPracticeQuestionInputSchema = Schema.Struct({
  slotId: Schema.String.check(Schema.isUUID())
});

export const practiceSchema = Schema.Struct({
  projectId: projectIdSchema,
  enabled: Schema.Boolean,
  epoch: Schema.NullOr(Schema.String),
  slots: Schema.Array(practiceSlotSchema)
});

export const publishPracticeSlotInputSchema = Schema.Struct({
  slotId: Schema.String.check(Schema.isUUID()),
  versionId: materialVersionIdSchema
});

export const learningEndpoints = {
  practice: liveQuery(
    'learning.practice',
    {
      payload: practiceInputSchema,
      success: practiceSchema,
      error: failureSchema
    },
    { dependencies: allDependencies, refresh: 'database' }
  ),
  startPractice: mutation(
    'learning.startPractice',
    {
      payload: startPracticeInputSchema,
      success: practiceSchema,
      error: failureSchema
    },
    { changes: [dependency.learning] }
  ),
  stopPractice: mutation(
    'learning.stopPractice',
    {
      payload: practiceInputSchema,
      success: practiceSchema,
      error: failureSchema
    },
    { changes: [dependency.learning] }
  ),
  answerPracticeQuestion: mutation(
    'learning.answerPracticeQuestion',
    {
      payload: answerPracticeQuestionInputSchema,
      success: quizAttemptSchema,
      error: failureSchema
    },
    { changes: [dependency.learning] }
  ),
  retryPracticeQuestion: mutation(
    'learning.retryPracticeQuestion',
    {
      payload: retryPracticeQuestionInputSchema,
      success: practiceSlotSchema,
      error: failureSchema
    },
    { changes: [dependency.learning] }
  ),
  attempt: liveQuery(
    'learning.attempt',
    {
      payload: attemptInputSchema,
      success: quizAttemptSchema,
      error: failureSchema
    },
    { dependencies: allDependencies, refresh: 'database' }
  ),
  findAttempt: liveQuery(
    'learning.findAttempt',
    {
      payload: attemptInputSchema,
      success: Schema.Option(quizAttemptSchema),
      error: failureSchema
    },
    { dependencies: allDependencies, refresh: 'database' }
  ),
  card: liveQuery(
    'learning.card',
    { payload: cardInputSchema, success: cardSchema, error: failureSchema },
    { dependencies: allDependencies, refresh: 'database' }
  ),
  findCard: liveQuery(
    'learning.findCard',
    {
      payload: cardInputSchema,
      success: Schema.Option(cardSchema),
      error: failureSchema
    },
    { dependencies: allDependencies, refresh: 'database' }
  ),
  answerQuestion: mutation(
    'learning.answerQuestion',
    {
      payload: answerQuestionInputSchema,
      success: quizAttemptInProgressSchema,
      error: failureSchema
    },
    { changes: [dependency.learning] }
  ),
  finishQuiz: mutation(
    'learning.finishQuiz',
    {
      payload: attemptInputSchema,
      success: quizAttemptCompletedSchema,
      error: failureSchema
    },
    { changes: [dependency.learning] }
  ),
  gradeResponse: mutation(
    'learning.gradeResponse',
    {
      payload: gradeResponseInputSchema,
      success: quizAttemptInProgressSchema,
      error: failureSchema
    },
    { changes: [dependency.learning] }
  ),
  startQuiz: mutation(
    'learning.startQuiz',
    {
      payload: startQuizInputSchema,
      success: quizAttemptInProgressSchema,
      error: failureSchema
    },
    { changes: [dependency.learning] }
  ),
  reviewCard: mutation(
    'learning.reviewCard',
    {
      payload: reviewCardInputSchema,
      success: reviewedCardSchema,
      error: failureSchema
    },
    { changes: [dependency.learning] }
  ),
  dueCards: liveQuery(
    'learning.dueCards',
    {
      payload: dueCardsInputSchema,
      success: dueCardsPageSchema,
      error: failureSchema
    },
    { dependencies: allDependencies, refresh: 'database' }
  ),
  studySummary: liveQuery(
    'learning.studySummary',
    {
      payload: studySummaryInputSchema,
      success: studySummarySchema,
      error: failureSchema
    },
    { dependencies: allDependencies, refresh: 'database' }
  ),
  attempts: liveQuery(
    'learning.attempts',
    {
      payload: attemptsInputSchema,
      success: attemptsPageSchema,
      error: failureSchema
    },
    { dependencies: allDependencies, refresh: 'database' }
  ),
  materialProgress: liveQuery(
    'learning.materialProgress',
    {
      payload: materialProgressInputSchema,
      success: Schema.Array(materialProgressSchema),
      error: failureSchema
    },
    { dependencies: allDependencies, refresh: 'database' }
  ),
  reviewHistory: liveQuery(
    'learning.reviewHistory',
    {
      payload: reviewHistoryInputSchema,
      success: reviewHistoryPageSchema,
      error: failureSchema
    },
    { dependencies: allDependencies, refresh: 'database' }
  )
};

export const LearningRpc = endpointGroup(learningEndpoints);
