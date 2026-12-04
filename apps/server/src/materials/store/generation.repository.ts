/** @file Builds materials generation queries and mutations with bound store resources. */

import * as input from '@study/contracts';
import {
  errorKindSchema,
  materialGenerationHistorySchema,
  materialGenerationHistoryReferencesSchema,
  materialGenerationInputSchema,
  materialGenerationPublicationSchema,
  materialGenerationRequestedSchema,
  materialGenerationSchema,
  materialGenerationSnapshotSchema,
  projectIdSchema,
  resolvedContentInputSchema
} from '@study/contracts';
import type { StoreResources } from './store-resources.repository.ts';
import { Schema } from 'effect';

import { makeGenerationHistory } from './generation-history.repository.ts';
import { makeGenerationPublication } from './generation-publication.repository.ts';
import { makeGenerationQueries } from './generation-queries.repository.ts';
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
      generationHistory: ({ request, snapshot }) => makeGenerationHistory(resources)(request, snapshot),
      materialGeneration: (value) => generationContext(value.requestId, value.eventId, value.verifyOnly)!
    },
    mutations: {
      cancelGeneration: cancelGeneration,
      prepareRetry: prepareGenerationRetry,
      prepareFailure: prepareGenerationFailure,
      openScope: (value) => setGenerationScope(value, true),
      closeScope: (value) => setGenerationScope(value, false),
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
