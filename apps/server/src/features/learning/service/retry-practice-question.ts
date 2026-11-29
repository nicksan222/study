/** @file Retries a practice slot and enqueues generation in the same transaction. */

import type { retryPracticeQuestionInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { PracticeStore } from '#server/features/learning/store/practice';

import { requestSlot } from './request-practice-slot.ts';

export const retryPracticeQuestion = (input: typeof retryPracticeQuestionInputSchema.Type) =>
  transaction((tx) => {
    const result = tx.store(PracticeStore).retry(input);

    if (result.requested)
      requestSlot(
        tx,
        result.slot.slotId,
        result.slot.projectId,
        result.slot.epoch,
        Number(result.slot.generationAttempt)
      );

    return result.slot;
  });
