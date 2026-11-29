/** @file Records a current transform failure with its native ownership guard. */

import type * as t from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { PageTransformsStore } from '#server/features/pages/store/transforms';

export function failTransform(v: {
  requestId: string;
  eventId: string;
  errorKind: typeof t.transformSnapshotSchema.Type.errorKind;
}) {
  return publicationTransaction((tx) => {
    const old = tx.store(PageTransformsStore).transform(v);

    if (old.eventId !== v.eventId || old.cancelled || old.resultVersionId !== null) return;

    tx.store(PageTransformsStore).changeTransform({ ...v, cancel: false });
    tx.emit({
      type: 'PageGenerationFailed',
      eventId: `document-failed/${v.eventId}`,
      causationId: v.eventId,
      correlationId: v.requestId,
      inputVersion: 1,
      depth: 1,
      requestId: v.requestId,
      generationEventId: v.eventId,
      errorKind: v.errorKind ?? 'internal'
    });
  });
}
