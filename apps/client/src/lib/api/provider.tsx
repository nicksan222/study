import type { ClientLink } from '@orpc/client';
import { QueryClientProvider } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { createContext, use, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { configureRpcTransport, orpc } from './client.ts';
import { invalidateChange, queryClient as applicationQueryClient } from './query-client.ts';

/** `connecting` until the first stream opens; `reconnecting` after the server was lost. */
export type ChangeStreamStatus = 'connecting' | 'connected' | 'reconnecting';

const StatusContext = createContext<ChangeStreamStatus>('connecting');

const reconnectDelayMs = 500;

const maxReconnectDelayMs = 10_000;

function wait(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();

  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);

    signal.addEventListener('abort', done, { once: true });
  });
}

const changeStreamOptions = orpc.system.changes.experimental_streamedOptions({
  input: {},
  queryFnOptions: { maxChunks: 1 },
  retry: false,
  networkMode: 'always'
});

/** Follows committed scopes and refreshes the cache whenever the stream connects. */
export function useChangeStream(queryClient: QueryClient): ChangeStreamStatus {
  const [status, setStatus] = useState<ChangeStreamStatus>('connecting');

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    const { queryKey } = changeStreamOptions;
    let failures = 0;
    let connected = false;
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (
        event.type !== 'updated' ||
        event.query.queryKey !== queryKey ||
        event.action.type !== 'success' ||
        !event.action.manual
      )
        return;

      if (!connected) {
        connected = true;
        failures = 0;
        setStatus('connected');
        void queryClient.invalidateQueries({ predicate: (query) => query.queryKey !== queryKey });
      }

      const change = queryClient.getQueryData(queryKey)?.at(-1);

      if (change) void invalidateChange(queryClient, change);
    });

    void (async () => {
      while (!signal.aborted) {
        try {
          await queryClient.fetchQuery(changeStreamOptions);
        } catch {
          /* Reconnect below to refresh any reads that changed during the outage. */
        }

        if (signal.aborted) return;

        connected = false;
        setStatus('reconnecting');
        await wait(Math.min(reconnectDelayMs * 2 ** failures++, maxReconnectDelayMs), signal);
      }
    })();

    return () => {
      controller.abort();
      unsubscribe();
      void queryClient.cancelQueries({ queryKey, exact: true });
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
  readonly transport?: ClientLink<object>;
  readonly queryClient?: QueryClient;
}) {
  // Configured during render so the first queries of this tree already use the link.
  if (transport) configureRpcTransport(transport);

  const [owned] = useState(() => queryClient ?? queryClientOf(transport) ?? applicationQueryClient);
  const status = useChangeStream(owned);

  return (
    <QueryClientProvider client={owned}>
      <StatusContext value={status}>{children}</StatusContext>
    </QueryClientProvider>
  );
}

/** Shared across module instances, like the configured link, so reloaded modules find one cache. */
const linkedQueryClients: WeakMap<ClientLink<object>, QueryClient> = Reflect.get(
  globalThis,
  Symbol.for('study.api.queryClients')
) ?? new WeakMap();

Reflect.set(globalThis, Symbol.for('study.api.queryClients'), linkedQueryClients);

/** Trees given `transport` share this cache, so the link's owner can refresh their reads. */
export function linkQueryClient(transport: ClientLink<object>, queryClient: QueryClient): void {
  linkedQueryClients.set(transport, queryClient);
}

function queryClientOf(transport: ClientLink<object> | undefined): QueryClient | undefined {
  return transport ? linkedQueryClients.get(transport) : undefined;
}
