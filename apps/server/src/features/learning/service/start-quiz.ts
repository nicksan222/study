/** @file Freezes the selected quiz version into a new attempt. */

import type { startQuizInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { AttemptStore } from '#server/features/learning/store/index';

export const startQuiz = (input: typeof startQuizInputSchema.Type) =>
  transaction((tx) => tx.store(AttemptStore).startQuiz(input));
