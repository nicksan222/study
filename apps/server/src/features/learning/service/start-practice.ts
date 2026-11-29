/** @file Starts practice and requests its initial slots in the same transaction. */

import type { startPracticeInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { PracticeStore } from '#server/features/learning/store/practice';
import { validateContentInputsInTransaction } from '#server/features/materials/index';

import { requestSlot } from './request-practice-slot.ts';

export const startPractice = (input: typeof startPracticeInputSchema.Type) =>
  transaction((tx) => {
    validateContentInputsInTransaction(tx, input.inputs, input.projectId, true);
    const ids = tx.store(PracticeStore).start(input);

    const result = tx.store(PracticeStore).practice({ projectId: input.projectId });

    for (const id of ids) requestSlot(tx, id, input.projectId, result.epoch!);

    return result;
  });
