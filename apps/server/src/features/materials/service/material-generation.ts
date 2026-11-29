/** @file Reads a generation and calculates its current cancellation state. */

import { transaction } from '@study/server';

import { MaterialGenerationStore } from '#server/features/materials/store/index';
import { correlatedExecutions } from '#server/features/workflows/index';

import { assertContentInputs } from './content-inputs.ts';
import { assertGenerationActive } from './generation.ts';

export function materialGeneration(value: {
  requestId: string;
  eventId?: string;
  verifyOnly?: boolean;
}) {
  return transaction((tx) => {
    const request = tx.store(MaterialGenerationStore).materialGeneration(value);

    const cancelled =
      request.resultVersionId === null &&
      (request.cancelled ||
        correlatedExecutions(tx, request.id).some(
          (run) =>
            run.workflow === 'material-generation/v1' &&
            (run.status === 'cancelled' || run.status === 'cancelling')
        ));

    if (!value.verifyOnly && request.resultVersionId === null) {
      assertGenerationActive(tx, request.id);
      assertContentInputs(tx, request.inputs, request.projectId, true);
    }

    return { ...request, cancelled };
  });
}
