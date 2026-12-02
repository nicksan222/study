/** @file Owns quizzes within this feature. */

import type {
  QuizAnswerSubmitted,
  QuizAttemptId,
  QuizQuestionId,
  answerQuestionInputSchema,
  attemptInputSchema,
  attemptsInputSchema,
  gradeResponseInputSchema,
  materialProgressInputSchema,
  publishGradeInputSchema,
  startQuizInputSchema
} from '@study/contracts';
import { atomic, impactToken, publicationAtomic } from '@study/server';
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
    gradingSnapshot: atomic((tx, input: QuizAnswerSubmitted) =>
      tx.store(AttemptStore).gradingSnapshot(input)
    ),
    attempt: atomic((tx, id: QuizAttemptId) => tx.store(AttemptStore).attempt(id)),
    findAttempt: atomic((tx, id: QuizAttemptId) => tx.store(AttemptStore).findAttempt(id)),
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
    finishQuiz: atomic((tx, input: typeof attemptInputSchema.Type) =>
      tx.store(AttemptStore).finishQuiz(input)
    ),
    gradeResponse: atomic((tx, input: typeof gradeResponseInputSchema.Type) =>
      tx.store(AttemptStore).gradeResponse(input)
    ),
    publishGrade: publicationAtomic((tx, input: typeof publishGradeInputSchema.Type) =>
      tx.store(AttemptStore).publishGrade(input)
    ),
    startQuiz: atomic((tx, input: typeof startQuizInputSchema.Type) =>
      tx.store(AttemptStore).startQuiz(input)
    ),
    attempts: atomic((tx, input: typeof attemptsInputSchema.Type) =>
      tx.store(AttemptStore).attempts(input)
    )
  };
}
