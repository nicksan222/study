/** @file Emits practice generation requests from the caller transaction. */

import type { practiceInputSchema } from '@study/contracts';
import type { Transaction } from '@study/server';

export const requestSlot = (
  tx: Transaction,
  slotId: string,
  projectId: typeof practiceInputSchema.Type.projectId,
  epoch: string,
  generationAttempt = 0
) => {
  tx.emit({
    type: 'PracticeSlotRequested',
    eventId: crypto.randomUUID(),
    causationId: null,
    correlationId: slotId,
    inputVersion: 1,
    depth: 0,
    slotId,
    projectId,
    epoch,
    generationAttempt
  });
};
