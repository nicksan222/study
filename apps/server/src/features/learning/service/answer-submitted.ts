/** @file Queues durable grading for submitted open answers. */

import type { QuizAttemptId, QuizQuestionId } from '@study/contracts';
import { impactToken } from '@study/server';
import type { Transaction } from '@study/server';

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
