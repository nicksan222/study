/** @file Quiz attempts: starting, answering, grading and finishing them. */

import type {
  QuizAnswerSubmitted,
  QuizAttemptId,
  answerQuestionInputSchema,
  attemptInputSchema,
  attemptsInputSchema,
  materialProgressInputSchema,
  publishGradeInputSchema,
  startQuizInputSchema
} from '@study/contracts';
import { atomic, publicationAtomic } from '@study/server';

import { LearningStore } from '#server/features/learning/store/index';
import { Settings } from '#server/features/settings/index';

import { emitAnswerSubmitted } from './answer-submitted.ts';

export const attempt = atomic((tx, id: QuizAttemptId) => tx.store(LearningStore).attempt(id));

export const attempts = atomic((tx, input: typeof attemptsInputSchema.Type) =>
  tx.store(LearningStore).attempts(input)
);

export const gradingSnapshot = atomic((tx, event: QuizAnswerSubmitted) =>
  tx.store(LearningStore).gradingSnapshot(event)
);

export const materialProgress = atomic(
  (tx, { materialIds }: typeof materialProgressInputSchema.Type) =>
    tx
      .store(LearningStore)
      .materialProgress(materialIds, Settings.reviewSettingsInTransaction(tx).newCardsPerDay)
);

export const startQuiz = atomic((tx, input: typeof startQuizInputSchema.Type) =>
  tx.store(LearningStore).startQuiz(input)
);

export const answerQuestion = atomic((tx, input: typeof answerQuestionInputSchema.Type) => {
  const result = tx.store(LearningStore).answerQuestion(input);

  if (input.answer.type === 'open')
    emitAnswerSubmitted(tx, input.attemptId, input.questionId, input.answer.answer);

  return result;
});

export const finishQuiz = atomic((tx, input: typeof attemptInputSchema.Type) =>
  tx.store(LearningStore).finishQuiz(input)
);

export const publishGrade = publicationAtomic((tx, input: typeof publishGradeInputSchema.Type) =>
  tx.store(LearningStore).publishGrade(input)
);
