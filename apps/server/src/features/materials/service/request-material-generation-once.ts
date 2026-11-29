/** @file Records a generation request at most once for a supplied identity. */

import type { materialGenerationInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialGenerationStore } from '#server/features/materials/store/index';

import { assertContentInputs } from './content-inputs.ts';

export function requestMaterialGenerationOnce(value: {
  requestId: string;
  request: typeof materialGenerationInputSchema.Type;
}) {
  return transaction((tx) => {
    assertContentInputs(tx, value.request.inputs, value.request.projectId, true);
    const { request, created } = tx.store(MaterialGenerationStore).requestOnce(value);

    if (created)
      tx.emit({
        type: 'MaterialGenerationRequested',
        eventId: request.id,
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
