/** @file Commits a quiz answer and requests grading for open answers. */

import type { answerQuestionInputSchema } from '@study/contracts';
import { transaction } from '@study/server';
import { CryptoHasher } from 'bun';

import { AttemptStore } from '#server/features/learning/store/index';

export const answerQuestion = (input: typeof answerQuestionInputSchema.Type) =>
  transaction((tx) => {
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
  });
