/** @file Lists active generations whose execution is still eligible. */

import type { ProjectId } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialActiveGenerationsStore } from '#server/features/materials/store/index';
import { correlatedExecutions } from '#server/features/workflows/index';

export function activeMaterialGenerations(value: { projectId?: ProjectId }) {
  return transaction((tx) =>
    tx
      .store(MaterialActiveGenerationsStore)
      .activeGenerations(value)
      .filter(
        (request) =>
          !correlatedExecutions(tx, request.id).some(
            (run) =>
              run.workflow === 'material-generation/v1' &&
              (run.status === 'cancelled' || run.status === 'cancelling')
          )
      )
  );
}
