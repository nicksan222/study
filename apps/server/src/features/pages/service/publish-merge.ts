/** @file Publishes a page merge under its native ownership guard. */

import type * as t from '@study/contracts';
import { StudyError } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { PageTransformsStore } from '#server/features/pages/store/transforms';

import { mergeContextInTransaction } from './merge-context.ts';
import { publishTransform } from './publish-transform.ts';

export function publishMerge(v: typeof t.transformPublicationSchema.Type) {
  return publicationTransaction((tx) => {
    const request = tx.store(PageTransformsStore).transform(v);

    if (!request.merge) throw new StudyError('invalid_input', 'Not a page merge');

    return publishTransform(
      tx,
      request.resultVersionId === null ? mergeContextInTransaction(tx, v) : undefined,
      v
    );
  });
}
