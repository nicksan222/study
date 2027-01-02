import { z } from 'zod';

import { errorKindSchema } from '#api/errors';
import {
  matchingDefinitionIdSchema,
  matchingTermIdSchema,
  materialIdSchema,
  materialVersionIdSchema,
  quizAttemptIdSchema,
  quizChoiceIdSchema,
  quizOrderingItemIdSchema,
  quizQuestionIdSchema
} from '#api/ids';
import { configurationWaitReasonSchema } from '#workflows/api';

import { matchingAnswerSchema, orderingAnswerSchema } from './quiz-answer.entity.ts';

const quizAttemptRowSchema = z.object({
  id: quizAttemptIdSchema,
  version_id: materialVersionIdSchema,
  status: z.enum(['in_progress', 'completed']),
  started_at: z.bigint(),
  finished_at: z.bigint().nullable()
});

const questionFields = {
  id: quizQuestionIdSchema,
  position: z.bigint(),
  prompt: z.string()
};

const openQuestionFields = {
  ...questionFields,
  kind: z.literal('open'),
  answer: z.object({ type: z.literal('open'), answer: z.string() }).nullable()
};

const choiceQuestionFields = {
  ...questionFields,
  kind: z.enum(['single_choice', 'multiple_choice', 'true_false']),
  answer: z.object({ type: z.literal('choice'), choiceIds: z.array(quizChoiceIdSchema) }).nullable()
};

const orderingQuestionFields = {
  ...questionFields,
  kind: z.literal('ordering'),
  items: z.array(z.object({ id: quizOrderingItemIdSchema, text: z.string() })),
  answer: orderingAnswerSchema.nullable()
};

const matchingQuestionFields = {
  ...questionFields,
  kind: z.literal('matching'),
  answer: matchingAnswerSchema.nullable(),
  terms: z.array(z.object({ id: matchingTermIdSchema, text: z.string() })),
  definitions: z.array(z.object({ id: matchingDefinitionIdSchema, text: z.string() }))
};

const inProgressQuestionSchema = z.union([
  z.object(matchingQuestionFields),
  z.object(orderingQuestionFields),
  z.object(openQuestionFields),
  z.object({ ...openQuestionFields, kind: z.literal('fill_blank') }),
  z.object({
    ...choiceQuestionFields,
    choices: z.array(z.object({ id: quizChoiceIdSchema, position: z.bigint(), text: z.string() }))
  })
]);

const resultFields = {
  explanation: z.string(),
  score: z.number().nullable(),
  feedback: z.string().nullable(),
  grading: z.enum(['unanswered', 'ungraded', 'graded'])
};

/** Set on an ungraded written answer whose grade is paused or cannot arrive. */
const gradingStateSchema = z.object({
  configurationWaitReason: configurationWaitReasonSchema.optional(),
  failureKind: errorKindSchema.optional()
});

export type GradingState = z.infer<typeof gradingStateSchema>;

const textResultFields = {
  ...resultFields,
  ...gradingStateSchema.shape,
  referenceAnswer: z.string().nullable()
};

const completedQuestionSchema = z.union([
  z.object({
    ...orderingQuestionFields,
    ...resultFields,
    correctItemIds: z.array(quizOrderingItemIdSchema)
  }),
  z.object({
    ...matchingQuestionFields,
    ...resultFields,
    pairs: z.array(
      z.object({
        termId: matchingTermIdSchema,
        definitionId: matchingDefinitionIdSchema,
        score: z.number()
      })
    )
  }),
  z.object({ ...openQuestionFields, ...textResultFields }),
  z.object({
    ...openQuestionFields,
    kind: z.literal('fill_blank'),
    ...textResultFields
  }),
  z.object({
    ...choiceQuestionFields,
    ...resultFields,
    choices: z.array(
      z.object({
        id: quizChoiceIdSchema,
        position: z.bigint(),
        text: z.string(),
        isCorrect: z.boolean()
      })
    )
  })
]);

export type QuizAttemptCompletedQuestion = z.infer<typeof completedQuestionSchema>;

export const quizAttemptInProgressSchema = z.object({
  results: z.array(completedQuestionSchema).optional(),
  feedbackTiming: z.enum(['end', 'immediate']).optional(),
  practiceSlotId: z.uuid().optional(),
  id: quizAttemptIdSchema,
  versionId: materialVersionIdSchema,
  materialId: materialIdSchema,
  startedAt: z.bigint(),
  status: z.literal('in_progress'),
  questions: z.array(inProgressQuestionSchema)
});

export type QuizAttemptInProgress = z.infer<typeof quizAttemptInProgressSchema>;

export const quizAttemptCompletedSchema = z.object({
  practiceSlotId: z.uuid().optional(),
  id: quizAttemptIdSchema,
  versionId: materialVersionIdSchema,
  materialId: materialIdSchema,
  startedAt: z.bigint(),
  status: z.literal('completed'),
  finishedAt: z.bigint(),
  questions: z.array(completedQuestionSchema),
  scoring: z.object({
    complete: z.boolean(),
    gradedCount: z.number(),
    questionCount: z.number(),
    earned: z.number(),
    score: z.number().nullable()
  })
});

export type QuizAttemptCompleted = z.infer<typeof quizAttemptCompletedSchema>;

export const quizAttemptSchema = z.union([quizAttemptInProgressSchema, quizAttemptCompletedSchema]);

export type QuizAttempt = z.infer<typeof quizAttemptSchema>;

export const attemptSummarySchema = z.object({
  attempt: quizAttemptRowSchema,
  materialId: materialIdSchema
});

/** The captured question and answer an open-answer grade is computed from. */
const gradingSnapshotSchema = z.object({
  attemptId: quizAttemptIdSchema,
  questionId: quizQuestionIdSchema,
  versionId: materialVersionIdSchema,
  materialId: materialIdSchema,
  prompt: z.string(),
  referenceAnswer: z.string(),
  learnerAnswer: z.string()
});

export type GradingSnapshot = z.infer<typeof gradingSnapshotSchema>;
