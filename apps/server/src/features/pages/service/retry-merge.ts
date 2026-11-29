/** @file Retries a standalone merge or study-notes request. */

import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';

import { PageTransformsStore } from '#server/features/pages/store/transforms';

import { retryTransform } from './retry-transform.ts';

export function retryMerge(v: { requestId: string; retryId: string }) {
  return transaction((tx) => {
    const request = tx.store(PageTransformsStore).transform(v);

    if (!request.merge && !request.studyNotes)
      throw new StudyError('invalid_input', 'Not a standalone generation');

    return retryTransform(tx, v);
  });
}
