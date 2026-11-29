/** @file Publishes a response grade under the workflow publication guard. */

import type { publishGradeInputSchema } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { AttemptStore } from '#server/features/learning/store/index';

export const publishGrade = (input: typeof publishGradeInputSchema.Type) =>
  publicationTransaction((tx) => {
    return tx.store(AttemptStore).publishGrade(input);
  });
