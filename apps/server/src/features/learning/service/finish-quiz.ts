/** @file Finishes a quiz attempt in the caller database. */

import type { attemptInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { AttemptStore } from '#server/features/learning/store/index';

export const finishQuiz = (input: typeof attemptInputSchema.Type) =>
  transaction((tx) => tx.store(AttemptStore).finishQuiz(input));
