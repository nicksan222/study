/** @file Publishes generated study notes from retained evidence. */

import type { transformPublicationSchema } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import {
  transformInTransaction,
  publishTransformInTransaction
} from '#server/features/pages/index';

import { studyNotesContext } from './study-notes.ts';

export function publishStudyNotes(input: typeof transformPublicationSchema.Type) {
  return publicationTransaction((tx) => {
    const request = transformInTransaction(tx, input);
    const context = request.resultVersionId === null ? studyNotesContext(tx, request) : undefined;

    return publishTransformInTransaction(tx, context, input);
  });
}
