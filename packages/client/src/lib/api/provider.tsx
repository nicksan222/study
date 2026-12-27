import type { Change } from '@study/server/api';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import type { Query } from '@tanstack/react-query';
import { createContext, use, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { orpc, connectServerLink } from './client.ts';
import type { ServerLink } from './client.ts';
import { networkMode, reads, queryClient as applicationQueryClient } from './query-client.ts';

/** `connecting` until the first stream opens; `reconnecting` after the server was lost. */
export type ChangeStreamStatus = 'connecting' | 'connected' | 'reconnecting';

const StatusContext = createContext<ChangeStreamStatus>('connecting');

const reconnectDelayMs = 500;

const maxReconnectDelayMs = 10_000;

/** Complete the current reads before refreshing scopes changed again during the request. */
function changeRefreshQueue(queryClient: QueryClient) {
  const active = new Set<Query>();
  const pending = new Set<Query>();
  let subscribed = true;

  async function refresh(query: Query) {
    if (active.has(query)) {
      pending.add(query);

      return;
    }

    active.add(query);

    try {
      // Let a read already in flight settle, then reread the commit that arrived during it.
      if (query.state.fetchStatus === 'fetching') await query.promise?.catch(() => undefined);

      do {
        if (!subscribed || queryClient.getQueryCache().get(query.queryHash) !== query) return;

        pending.delete(query);
        // Matching by identity: comparing keys would hash the whole cache for every read refreshed.
        await queryClient.invalidateQueries({ predicate: (cached) => cached === query });
      } while (pending.has(query));
    } finally {
      active.delete(query);
      pending.delete(query);
    }
  }

  return {
    refresh(change?: Change) {
      for (const query of queryClient.getQueryCache().getAll()) {
        if (change && !reads(query, change)) continue;

        // A settled read nobody is showing has nothing to refetch until it is shown again.
        if (!query.isActive() && query.state.fetchStatus === 'idle') query.invalidate();
        else void refresh(query);
      }
    },
    close() {
      subscribed = false;
    }
  };
}

/**
 * Follows the server's committed changes: each event invalidates queries that read a changed
 * scope, and every reconnect invalidates everything that may have changed while away.
 */
export function useChangeStream(queryClient: QueryClient): ChangeStreamStatus {
  const [status, setStatus] = useState<ChangeStreamStatus>('connecting');

  useEffect(() => {
    const streamed = orpc.system.changes.experimental_streamedOptions({
      input: {},
      queryFnOptions: { maxChunks: 1 }
    });
    // A broad refresh of application reads must complete while the change stream stays open.
    const streamClient = new QueryClient();

    streamClient.mount();
    const observer = new QueryObserver<Change[]>(streamClient, {
      ...streamed,
      networkMode: networkMode(),
      queryFn: async (context): Promise<Change[]> => {
        await streamed.queryFn(context);

        throw new Error('Change stream closed');
      },
      retry: true,
      retryDelay: (failures) => Math.min(reconnectDelayMs * 2 ** failures, maxReconnectDelayMs),
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      structuralSharing: false,
      gcTime: 0
    });
    const changes = changeRefreshQueue(queryClient);
    let last: Change[] | undefined;
    let failures = 0;
    let connected = false;

    const unsubscribe = observer.subscribe((result) => {
      if (result.failureCount > failures) setStatus('reconnecting');

      failures = result.failureCount;

      if (result.data === undefined || result.data === last) return;

      last = result.data;

      if (!result.data.length) {
        setStatus('connected');

        if (connected) changes.refresh();

        connected = true;
      } else {
        changes.refresh(result.data[0]!);
      }
    });

    return () => {
      changes.close();
      unsubscribe();
      streamClient.unmount();
    };
  }, [queryClient]);

  return status;
}

export function useChangeStreamStatus(): ChangeStreamStatus {
  return use(StatusContext);
}

/** Query cache, server change stream and connection status for the application. */
export function ApiProvider({
  children,
  transport,
  queryClient
}: {
  readonly children: ReactNode;
  /** Routes every call through this link instead of the Study server. */
  readonly transport?: ServerLink;
  readonly queryClient?: QueryClient;
}) {
  // Configured during render so the first queries of this tree already use the link.
  if (transport) connectServerLink(transport);

  const [owned] = useState(() => queryClient ?? queryClientOf(transport) ?? applicationQueryClient);
  const status = useChangeStream(owned);

  return (
    <QueryClientProvider client={owned}>
      <StatusContext value={status}>{children}</StatusContext>
    </QueryClientProvider>
  );
}

/** Shared across module instances, like the configured link, so reloaded modules find one cache. */
const linkedQueryClients: WeakMap<ServerLink, QueryClient> =
  Reflect.get(globalThis, Symbol.for('study.api.queryClients')) ?? new WeakMap();

Reflect.set(globalThis, Symbol.for('study.api.queryClients'), linkedQueryClients);

/** Trees given `transport` share this cache, so the link's owner can refresh their reads. */
export function linkQueryClient(transport: ServerLink, queryClient: QueryClient): void {
  linkedQueryClients.set(transport, queryClient);
}

function queryClientOf(transport: ServerLink | undefined): QueryClient | undefined {
  return transport ? linkedQueryClients.get(transport) : undefined;
}
