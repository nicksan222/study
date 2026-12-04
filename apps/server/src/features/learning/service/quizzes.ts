/** @file Quiz attempts: starting, answering, grading and finishing them. */

import type {
  answerQuestionInputSchema,
  materialProgressInputSchema,
  publishGradeInputSchema
} from '@study/contracts';
import { atomic, publicationAtomic, storeOperations } from '@study/server';

import { LearningStore } from '#server/features/learning/store/index';
import { Settings } from '#server/features/settings/index';

import { emitAnswerSubmitted } from './answer-submitted.ts';

export const { attempt, attempts, gradingSnapshot, startQuiz, finishQuiz } = storeOperations(
  LearningStore,
  'attempt',
  'attempts',
  'gradingSnapshot',
  'startQuiz',
  'finishQuiz'
);

export const materialProgress = atomic(
  (tx, { materialIds }: typeof materialProgressInputSchema.Type) =>
    tx
      .store(LearningStore)
      .materialProgress(materialIds, Settings.reviewSettingsInTransaction(tx).newCardsPerDay)
);

export const answerQuestion = atomic((tx, input: typeof answerQuestionInputSchema.Type) => {
  const result = tx.store(LearningStore).answerQuestion(input);

  if (input.answer.type === 'open')
    emitAnswerSubmitted(tx, input.attemptId, input.questionId, input.answer.answer);

  return result;
});

export const publishGrade = publicationAtomic((tx, input: typeof publishGradeInputSchema.Type) =>
  tx.store(LearningStore).publishGrade(input)
);
