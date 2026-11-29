/** @file Cancels a generation request and its correlated execution. */

import { transaction } from '@study/server';
import { Effect } from 'effect';

import { MaterialGenerationStore } from '#server/features/materials/store/index';
import { cancelCorrelatedExecutions } from '#server/features/workflows/index';

export const cancelMaterialGeneration = Effect.fnUntraced(function* (value: { requestId: string }) {
  const request = yield* transaction((tx) =>
    tx.store(MaterialGenerationStore).cancelGeneration(value)
  );

  if (request.resultVersionId === null)
    yield* cancelCorrelatedExecutions(request.id, 'material-generation/v1');

  return request;
});
