/** @file Persists a practice answer and schedules grading and replenishment. */

import type { answerPracticeQuestionInputSchema } from '@study/contracts';
import { transaction } from '@study/server';
import { CryptoHasher } from 'bun';

import { PracticeStore } from '#server/features/learning/store/practice';

import { requestSlot } from './request-practice-slot.ts';

export const answerPracticeQuestion = (input: typeof answerPracticeQuestionInputSchema.Type) =>
  transaction((tx) => {
    const result = tx.store(PracticeStore).answer(input);

    if (result.slotId && input.answer.type === 'open') {
      const eventId = crypto.randomUUID();

      tx.emit({
        type: 'QuizAnswerSubmitted',
        eventId,
        correlationId: eventId,
        causationId: null,
        inputVersion: 1,
        depth: 0,
        attemptId: result.attempt.id,
        questionId: result.questionId,
        answerHash: new CryptoHasher('sha256')
          .update(JSON.stringify([input.answer.answer, eventId]))
          .digest('hex')
      });
    }

    if (result.slotId) requestSlot(tx, result.slotId, result.projectId, result.epoch);

    return result.attempt;
  });
