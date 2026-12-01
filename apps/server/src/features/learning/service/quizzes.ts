/** @file Owns quizzes within this feature. */

import type {
  QuizAnswerSubmitted,
  QuizAttemptId,
  answerQuestionInputSchema,
  attemptInputSchema,
  attemptsInputSchema,
  gradeResponseInputSchema,
  materialProgressInputSchema,
  publishGradeInputSchema,
  startQuizInputSchema
} from '@study/contracts';
import { atomic, publicationTransaction } from '@study/server';
import { CryptoHasher } from 'bun';

import { AttemptStore, GradingSnapshotStore } from '#server/features/learning/store/index';
import { Settings } from '#server/features/settings/index';

export function learningQuizOperations() {
  return {
    gradingSnapshot: atomic((tx, input: QuizAnswerSubmitted) =>
      tx.store(GradingSnapshotStore).gradingSnapshot(input)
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

      if (input.answer.type === 'open') {
        const eventId = crypto.randomUUID();

        tx.emit({
          type: 'QuizAnswerSubmitted',
          eventId,
          correlationId: eventId,
          causationId: null,
          inputVersion: 1,
          depth: 0,
          attemptId: input.attemptId,
          questionId: input.questionId,
          answerHash: new CryptoHasher('sha256')
            .update(JSON.stringify([input.answer.answer, eventId]))
            .digest('hex')
        });
      }

      return result;
    }),
    finishQuiz: atomic((tx, input: typeof attemptInputSchema.Type) =>
      tx.store(AttemptStore).finishQuiz(input)
    ),
    gradeResponse: atomic((tx, input: typeof gradeResponseInputSchema.Type) =>
      tx.store(AttemptStore).gradeResponse(input)
    ),
    publishGrade: (input: typeof publishGradeInputSchema.Type) =>
      publicationTransaction((tx) => tx.store(AttemptStore).publishGrade(input)),
    startQuiz: atomic((tx, input: typeof startQuizInputSchema.Type) =>
      tx.store(AttemptStore).startQuiz(input)
    ),
    attempts: atomic((tx, input: typeof attemptsInputSchema.Type) => {
      const items = tx.store(AttemptStore).attempts(input);

      const last = items.at(-1);

      const more =
        last && items.length === input.limit
          ? tx.store(AttemptStore).attempts({ ...input, cursor: last.attempt.id, limit: 1 })
          : [];

      return { items, nextCursor: more.length && last ? last.attempt.id : null };
    })
  };
}
