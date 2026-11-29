/** @file Publishes generation failure for the current guarded execution. */

import type { ErrorKind } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { MaterialGenerationStore } from '#server/features/materials/store/index';

export function notifyMaterialGenerationFailed(value: {
  requestId: string;
  generationEventId: string;
  errorKind: ErrorKind;
}) {
  return publicationTransaction((tx) => {
    const { request, event, failureId, created } = tx
      .store(MaterialGenerationStore)
      .prepareFailure(value);

    if (created)
      tx.emit({
        type: 'MaterialGenerationFailed',
        eventId: failureId,
        causationId: event.eventId,
        correlationId: request.id,
        inputVersion: 1,
        depth: event.depth + 1,
        requestId: request.id,
        projectId: request.projectId,
        kind: request.kind,
        generationEventId: event.eventId,
        errorKind: value.errorKind
      });
  });
}
