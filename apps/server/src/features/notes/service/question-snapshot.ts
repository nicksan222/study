/** @file Reads the exact active message version used for question detection. */

import type { questionVersionInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { QuestionStore } from '#server/features/notes/store/questions';

export function questionSnapshot(input: typeof questionVersionInputSchema.Type) {
  return transaction((tx) => tx.store(QuestionStore).questionSnapshot(input));
}
