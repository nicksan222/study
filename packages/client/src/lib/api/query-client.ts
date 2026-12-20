import { StandardRPCJsonSerializer } from '@orpc/client/standard';
import {
  contract,
  isRetryable,
  policyOf,
  procedureAt,
  wireJsonSerializers
} from '@study/server/api';
import type { DependencyScope, Policy } from '@study/server/api';
import { hashKey, MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import type { Query, QueryKey } from '@tanstack/react-query';

import { serverOnThisDevice } from '../host.ts';
import { toStudyError } from './errors.ts';

/** A local server and its change stream remain reachable in airplane mode. */
export function networkMode() {
  return import.meta.env.MODE === 'worker' || serverOnThisDevice() ? 'always' : 'online';
}

/** How often a query whose source is outside the database rereads while observed. */
export const externalRefreshMs = 1_000;

const maxRetries = 3;

const maxRetryDelayMs = 30_000;

/** The contract policy of the procedure an oRPC query key or mutation key addresses. */
export function policyOfKey(key: QueryKey | undefined): Policy | undefined {
  const path = key?.[0];

  if (!Array.isArray(path) || !path.every((segment) => typeof segment === 'string')) return;

  const procedure = procedureAt(contract, path);

  return procedure ? policyOf(procedure) : undefined;
}

export function reads(query: Query, change: readonly DependencyScope[] | 'external'): boolean {
  const policy = policyOfKey(query.queryKey);

  if (policy?.kind !== 'query') return false;

  return change === 'external'
    ? policy.refresh === 'external'
    : policy.dependencies.some((scope) => change.includes(scope));
}

/** Refetch observed queries that read any of the changed scopes; others refetch when next used. */
export function invalidateChange(
  queryClient: QueryClient,
  change: readonly DependencyScope[] | 'external'
): Promise<void> {
  return queryClient.invalidateQueries({ predicate: (query) => reads(query, change) });
}

const keySerializer = new StandardRPCJsonSerializer({ customJsonSerializers: wireJsonSerializers });

/** Hashes keys in wire form, so inputs holding bigint IDs, dates or sets identify one query. */
export function hashQueryKey(key: QueryKey): string {
  const [json, meta] = keySerializer.serialize(key);

  return hashKey([json, meta]);
}

function retryDelay(attempt: number, error: unknown): number {
  const retryAfterMs = toStudyError(error).retryAfterMs;

  return retryAfterMs ?? Math.min(500 * 2 ** attempt, maxRetryDelayMs);
}

/**
 * Query defaults derived from contract policy: only transient failures retry, unauthorized or
 * missing reads drop their data, external reads poll until they fail, and mutations invalidate what they change.
 */
export function createQueryClient(): QueryClient {
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError(error, query) {
        const { kind } = toStudyError(error);

        if (kind === 'auth' || kind === 'not_found')
          query.setState({ data: undefined, dataUpdatedAt: 0 });
      }
    }),
    mutationCache: new MutationCache({
      onSuccess(_data, _variables, _context, mutation) {
        const policy = policyOfKey(mutation.options.mutationKey);

        // A write completes when it commits; the reads it affects refresh on their own time.
        if (policy?.kind === 'mutation') void invalidateChange(queryClient, policy.changes);
      }
    }),
    defaultOptions: {
      queries: {
        networkMode: networkMode(),
        queryKeyHashFn: hashQueryKey,
        retry: (failures, error) => failures < maxRetries && isRetryable(toStudyError(error).kind),
        retryDelay,
        // A failed external read waits for its reader's retry instead of failing again each poll.
        refetchInterval: (query) => {
          const policy = policyOfKey(query.queryKey);

          return policy?.kind === 'query' &&
            policy.refresh === 'external' &&
            query.state.status !== 'error'
            ? externalRefreshMs
            : false;
        }
      },
      mutations: { networkMode: networkMode(), retry: false }
    }
  });

  return queryClient;
}

/** The application's cache, for route loaders and code outside React; tests make their own. */
export const queryClient: QueryClient = createQueryClient();
