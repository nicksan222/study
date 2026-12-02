/** @file Owns quizzes within this feature. */

import type {
  QuizAttemptId,
  QuizQuestionId,
  answerQuestionInputSchema,
  materialProgressInputSchema,
  publishGradeInputSchema
} from '@study/contracts';
import { atomic, impactToken, publicationAtomic, storeOperation } from '@study/server';
import type { Transaction } from '@study/server';

import { AttemptStore } from '#server/features/learning/store/attempts';
import { Settings } from '#server/features/settings/index';

/** Queues durable grading for an open answer committed in the same transaction. */
export function emitAnswerSubmitted(
  tx: Transaction,
  attemptId: QuizAttemptId,
  questionId: QuizQuestionId,
  answer: string
) {
  const eventId = crypto.randomUUID();

  tx.emit({
    type: 'QuizAnswerSubmitted',
    eventId,
    correlationId: eventId,
    causationId: null,
    inputVersion: 1,
    depth: 0,
    attemptId,
    questionId,
    answerHash: impactToken([answer, eventId])
  });
}

export function learningQuizOperations() {
  return {
    gradingSnapshot: storeOperation(AttemptStore, 'gradingSnapshot'),
    attempt: storeOperation(AttemptStore, 'attempt'),
    findAttempt: storeOperation(AttemptStore, 'findAttempt'),
    materialProgress: atomic((tx, input: typeof materialProgressInputSchema.Type) =>
      tx
        .store(AttemptStore)
        .materialProgress({ ...input, ...Settings.reviewSettingsInTransaction(tx) })
    ),
    answerQuestion: atomic((tx, input: typeof answerQuestionInputSchema.Type) => {
      const result = tx.store(AttemptStore).answerQuestion(input);

      if (input.answer.type === 'open')
        emitAnswerSubmitted(tx, input.attemptId, input.questionId, input.answer.answer);

      return result;
    }),
    finishQuiz: storeOperation(AttemptStore, 'finishQuiz'),
    gradeResponse: storeOperation(AttemptStore, 'gradeResponse'),
    publishGrade: publicationAtomic((tx, input: typeof publishGradeInputSchema.Type) =>
      tx.store(AttemptStore).publishGrade(input)
    ),
    startQuiz: storeOperation(AttemptStore, 'startQuiz'),
    attempts: storeOperation(AttemptStore, 'attempts')
  };
}
