/** @file Reads and writes material generation requests. */

import { StudyError } from '@study/contracts';
import type {
  ProjectId,
  materialGenerationHistoryReferencesSchema,
  materialGenerationSnapshotSchema
} from '@study/contracts';
import type { StoreResources } from '@study/server';

import { makeGenerationHistory } from './generation-history.ts';
import { makeGenerationPublication } from './generation-publication.ts';
import { makeGenerationQueries } from './generation-queries.ts';
import { makeGenerationRequests } from './generation-requests.ts';

/** Material generation rows over one transaction. */
export function makeGenerationRows(resources: StoreResources) {
  const { activeGenerations, cancelGeneration, setGenerationScope } =
    makeGenerationQueries(resources);
  const {
    generationContext,
    prepareGenerationRetry,
    prepareGenerationFailure,
    requestGeneration,
    requestGenerationOnce
  } = makeGenerationRequests(resources);
  const { publishGeneration } = makeGenerationPublication(resources);
  const generationHistory = makeGenerationHistory(resources);

  return {
    generationHistory({
      request,
      snapshot
    }: {
      request: typeof materialGenerationSnapshotSchema.Type;
      snapshot?: typeof materialGenerationHistoryReferencesSchema.Type;
    }) {
      return generationHistory(request, snapshot);
    },
    materialGeneration(value: { requestId: string; eventId?: string; verifyOnly?: boolean }) {
      const request = generationContext(value.requestId, value.eventId, value.verifyOnly);

      if (!request) throw new StudyError('not_found', 'materialGeneration not found');

      return request;
    },
    activeGenerations,
    cancelGeneration,
    prepareGenerationRetry,
    prepareGenerationFailure,
    openGenerationScope: (value: { scopeId: string; projectId: ProjectId }) =>
      setGenerationScope(value, true),
    closeGenerationScope: (value: { scopeId: string; projectId: ProjectId }) =>
      setGenerationScope(value, false),
    requestGenerationOnce,
    publishGeneration,
    requestGeneration
  };
}
