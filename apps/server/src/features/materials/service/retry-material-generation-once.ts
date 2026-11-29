/** @file Records one generation retry for a supplied identity. */

import { transaction } from '@study/server';

import { MaterialGenerationStore } from '#server/features/materials/store/index';

import { assertContentInputs } from './content-inputs.ts';
import { assertGenerationActive } from './generation.ts';

export function retryMaterialGenerationOnce(value: { requestId: string; retryId: string }) {
  return transaction((tx) => {
    const { request, created } = tx.store(MaterialGenerationStore).prepareRetry(value);

    if (request.resultVersionId === null) {
      assertGenerationActive(tx, request.id);
      assertContentInputs(tx, request.inputs, request.projectId, true);
    }

    if (created)
      tx.emit({
        type: 'MaterialGenerationRequested',
        eventId: value.retryId,
        causationId: null,
        correlationId: request.id,
        inputVersion: 1,
        depth: 0,
        requestId: request.id,
        projectId: request.projectId,
        kind: request.kind
      });

    return request;
  });
}
