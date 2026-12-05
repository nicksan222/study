/** @file Builds materials generation queries and mutations with bound store resources. */

import type {
  materialGenerationHistoryReferencesSchema,
  materialGenerationSnapshotSchema
} from '@study/contracts';
import type { z } from 'zod';

import { makeGenerationHistory } from './material-generation-history.repository.ts';
import { makeGenerationPublication } from './material-generation-publication.repository.ts';
import { makeGenerationQueries } from './material-generation-queries.repository.ts';
import type { Scope as GenerationScope } from './material-generation-queries.repository.ts';
import { makeGenerationRequests } from './material-generation-requests.repository.ts';
import { required } from './material-reads.repository.ts';
import type { StoreResources } from './material-store-resources.repository.ts';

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
      materialGeneration: (value: { requestId: string; eventId?: string; verifyOnly?: boolean }) =>
        required(generationContext(value.requestId, value.eventId, value.verifyOnly))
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
