/** @file Reads the exact evidence retained by a study-notes request. */

import type { transformKeySchema } from '@study/contracts';
import { transaction } from '@study/server';

import { transformInTransaction } from '#server/features/pages/index';

import { studyNotesContext } from './study-notes.ts';

export function readStudyNotesContext(input: typeof transformKeySchema.Type) {
  return transaction((tx) => studyNotesContext(tx, transformInTransaction(tx, input)));
}
