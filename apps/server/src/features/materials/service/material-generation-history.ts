/** @file Reads comparison history against active and exact generation evidence. */

import type { materialGenerationHistoryReferencesSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialGenerationStore } from '#server/features/materials/store/index';

import { assertContentInputs } from './content-inputs.ts';
import { assertGenerationActive } from './generation.ts';

export function materialGenerationHistory(value: {
  requestId: string;
  snapshot?: typeof materialGenerationHistoryReferencesSchema.Type;
}) {
  return transaction((tx) => {
    assertGenerationActive(tx, value.requestId);
    const store = tx.store(MaterialGenerationStore);
    const request = store.materialGeneration(value);

    assertContentInputs(tx, request.inputs, request.projectId, true);

    return store.generationHistory({ request, snapshot: value.snapshot });
  });
}
