/** @file Cancels a transform and interrupts its work after commit. */

import type * as t from '@study/contracts';
import { transaction } from '@study/server';
import { Effect } from 'effect';

import { PageTransformsStore } from '#server/features/pages/store/transforms';
import { cancelCorrelatedExecutions } from '#server/features/workflows/index';

export const cancelTransform = Effect.fnUntraced(function* (v: typeof t.transformKeySchema.Type) {
  const request = yield* transaction((tx) =>
    tx.store(PageTransformsStore).changeTransform({ ...v, cancel: true, errorKind: null })
  );

  if (request.resultVersionId === null)
    yield* cancelCorrelatedExecutions(request.id, 'document-transform/v1');

  return request;
});
