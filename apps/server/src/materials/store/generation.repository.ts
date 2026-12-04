/** @file Builds materials generation queries and mutations with bound store resources. */

import type { z } from 'zod';
import type {
  materialGenerationHistoryReferencesSchema,
  materialGenerationSnapshotSchema
} from '@study/contracts';
import type { StoreResources } from './store-resources.repository.ts';

import { makeGenerationHistory } from './generation-history.repository.ts';
import { makeGenerationPublication } from './generation-publication.repository.ts';
import { makeGenerationQueries, type Scope as GenerationScope } from './generation-queries.repository.ts';
import { makeGenerationRequests } from './generation-requests.repository.ts';

export function makeMaterialGenerationStore(resources: StoreResources) {
  const { cancelGeneration, setGenerationScope } = makeGenerationQueries(resources);
  const {
    generationContext,
    prepareGenerationRetry,
    prepareGenerationFailure,
    requestGeneration,
    requestGenerationOnce
  } = makeGenerationRequests(resources);
  const { publishGeneration } = makeGenerationPublication(resources);

  return {
    queries: {
      generationHistory: ({
        request,
        snapshot
      }: {
        request: z.output<typeof materialGenerationSnapshotSchema>;
        snapshot?: z.output<typeof materialGenerationHistoryReferencesSchema>;
      }) => makeGenerationHistory(resources)(request, snapshot),
      materialGeneration: (value: { requestId: string; eventId?: string; verifyOnly?: boolean }) => generationContext(value.requestId, value.eventId, value.verifyOnly)!
    },
    mutations: {
      cancelGeneration: cancelGeneration,
      prepareRetry: prepareGenerationRetry,
      prepareFailure: prepareGenerationFailure,
      openScope: (value: GenerationScope) => setGenerationScope(value, true),
      closeScope: (value: GenerationScope) => setGenerationScope(value, false),
      requestOnce: requestGenerationOnce,
      publishGeneration: publishGeneration,
      request: requestGeneration
    }
  };
}

export function makeMaterialActiveGenerationsStore(resources: StoreResources) {
  return {
    queries: {
      activeGenerations: makeGenerationQueries(resources).activeGenerations
    },
    mutations: {}
  };
}
