/** @file Publishes the failure of the active source processing request. */

import type { SourcePublicationRequested } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import {
  SourceFailureNoticeStore,
  SourceProcessingStore
} from '#server/features/sources/store/index';

export function noticeSourceProcessingFailure(event: SourcePublicationRequested) {
  return publicationTransaction((tx) => {
    const state = tx.store(SourceProcessingStore).sourceProcessing(event.sourceId);

    if (state.revision !== event.inputVersion || state.requestId !== event.requestId) return;

    const eventId = `source-failed/${event.eventId}`;

    if (tx.store(SourceFailureNoticeStore).sourceFailureNotice(eventId)) return;

    tx.emit({
      type: 'SourceProcessingFailed',
      eventId,
      causationId: event.eventId,
      correlationId: event.correlationId,
      inputVersion: event.inputVersion,
      depth: event.depth + 1,
      sourceId: event.sourceId,
      requestId: event.requestId
    });
  });
}
