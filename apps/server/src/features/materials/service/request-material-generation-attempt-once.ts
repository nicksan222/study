/** @file Creates or resumes a specified durable generation attempt. */

import type { materialGenerationInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialGenerationStore } from '#server/features/materials/store/index';

import { assertContentInputs } from './content-inputs.ts';

export function requestMaterialGenerationAttemptOnce(value: {
  requestId: string;
  generationEventId: string;
  request: typeof materialGenerationInputSchema.Type;
}) {
  return transaction((tx) => {
    assertContentInputs(tx, value.request.inputs, value.request.projectId, true);
    const initial = tx.store(MaterialGenerationStore).requestOnce(value);

    const prepared =
      initial.created || value.generationEventId === value.requestId
        ? { request: initial.request, created: initial.created }
        : tx
            .store(MaterialGenerationStore)
            .prepareRetry({ requestId: value.requestId, retryId: value.generationEventId });

    if (prepared.created)
      tx.emit({
        type: 'MaterialGenerationRequested',
        eventId: value.generationEventId,
        causationId: null,
        correlationId: value.requestId,
        inputVersion: 1,
        depth: 0,
        requestId: value.requestId,
        projectId: prepared.request.projectId,
        kind: prepared.request.kind
      });

    return prepared.request;
  });
}
