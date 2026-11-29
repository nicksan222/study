/** @file Reads grading state for a submitted response. */

import type { gradeResponseInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { AttemptStore } from '#server/features/learning/store/index';

export const gradeResponse = (input: typeof gradeResponseInputSchema.Type) =>
  transaction((tx) => tx.store(AttemptStore).gradeResponse(input));
