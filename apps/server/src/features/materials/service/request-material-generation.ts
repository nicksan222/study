/** @file Records a generation request and its durable event together. */

import type { requestMaterialGenerationInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialGenerationStore } from '#server/features/materials/store/index';

import { assertContentInputs } from './content-inputs.ts';

export function requestMaterialGeneration(value: typeof requestMaterialGenerationInputSchema.Type) {
  return transaction((tx) => {
    const requestId = crypto.randomUUID();

    assertContentInputs(tx, value.inputs, value.projectId, true);

    const result = tx.store(MaterialGenerationStore).request({ requestId, request: value });

    tx.emit({
      type: 'MaterialGenerationRequested',
      eventId: requestId,
      causationId: null,
      correlationId: requestId,
      inputVersion: 1,
      depth: 0,
      requestId,
      projectId: result.projectId,
      kind: result.kind
    });

    return result;
  });
}
