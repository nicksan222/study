/** @file Publishes generated content only while its exact evidence remains valid. */

import type { materialGenerationPublicationSchema } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { MaterialGenerationStore } from '#server/features/materials/store/index';
import { materialIntegrity } from '#server/features/materials/store/transactions';

import { assertContentInputs } from './content-inputs.ts';
import { assertGenerationActive, emitGenerationPublication } from './generation.ts';

export function publishMaterialGeneration(value: typeof materialGenerationPublicationSchema.Type) {
  return publicationTransaction((tx) => {
    const request = tx
      .store(MaterialGenerationStore)
      .materialGeneration({ requestId: value.requestId, verifyOnly: true });

    if (request.resultVersionId === null) {
      assertGenerationActive(tx, request.id);
      assertContentInputs(tx, request.inputs, request.projectId, true);
    }

    const result = materialIntegrity(() =>
      tx.store(MaterialGenerationStore).publishGeneration({
        ...value,
        inputSnapshots:
          request.resultVersionId === null
            ? assertContentInputs(tx, request.inputs, request.projectId, true)
            : []
      })
    );

    emitGenerationPublication(tx, value.requestId, result);

    return result.versionId;
  });
}
