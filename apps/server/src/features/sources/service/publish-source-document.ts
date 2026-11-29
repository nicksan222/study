/** @file Publishes an extracted document within its workflow guard. */

import type { Document, SourcePublicationRequested } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { SourceStore } from '#server/features/sources/store/index';

export function publishSourceDocument(input: {
  event: SourcePublicationRequested;
  document: Document;
}) {
  return publicationTransaction((tx) => {
    const source = tx.store(SourceStore).source(input.event.sourceId);

    const { documentId, published } = tx.store(SourceStore).publishSourceDocument({
      id: input.event.sourceId,
      expectedRevision: input.event.inputVersion,
      requestId: input.event.requestId,
      document: input.document
    });

    if (published)
      tx.emit({
        type: 'SourceIndexed',
        eventId: crypto.randomUUID(),
        causationId: input.event.eventId,
        correlationId: input.event.correlationId,
        inputVersion: input.event.inputVersion,
        depth: input.event.depth + 1,
        projectId: source.projectId,
        sourceId: input.event.sourceId,
        documentId
      });

    return documentId;
  });
}
