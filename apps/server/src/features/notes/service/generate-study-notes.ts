/** @file Admits a study-notes request with validated retained evidence. */

import type { studyNotesRequestSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { requestStudyNotesInTransaction } from '#server/features/pages/index';

import { studyNotesContext } from './study-notes.ts';

export function generateStudyNotes(settings: typeof studyNotesRequestSchema.Type) {
  return transaction((tx) => {
    const { created, request } = requestStudyNotesInTransaction(tx, settings);

    if (created) studyNotesContext(tx, request, true);

    return request;
  });
}
