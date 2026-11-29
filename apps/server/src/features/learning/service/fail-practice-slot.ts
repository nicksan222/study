/** @file Records a practice generation failure under the publication guard. */

import type { ErrorKind, practiceInputSchema } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { PracticeStore } from '#server/features/learning/store/practice';

export const failPracticeSlot = (input: {
  slotId: string;
  projectId: typeof practiceInputSchema.Type.projectId;
  generationEventId: string;
  errorKind: ErrorKind;
}) =>
  publicationTransaction((tx) => {
    return tx.store(PracticeStore).fail(input);
  });
