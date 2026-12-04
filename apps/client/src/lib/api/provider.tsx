import type { ClientLink } from '@orpc/client';
import { QueryClientProvider } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { createContext, use, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { client, configureRpcTransport } from './client.ts';
import { invalidateChange, queryClient as applicationQueryClient } from './query-client.ts';

/** `connecting` until the first stream opens; `reconnecting` after the server was lost. */
export type ChangeStreamStatus = 'connecting' | 'connected' | 'reconnecting';

const StatusContext = createContext<ChangeStreamStatus>('connecting');

const reconnectDelayMs = 500;

const maxReconnectDelayMs = 10_000;

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);

    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });
}

/**
 * Follows the server's committed changes: each event invalidates queries that read a changed
 * scope, and every (re)connect invalidates everything that may have changed while away.
 */
export function useChangeStream(queryClient: QueryClient): ChangeStreamStatus {
  const [status, setStatus] = useState<ChangeStreamStatus>('connecting');

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    void (async () => {
      let failures = 0;

      while (!signal.aborted) {
        try {
          const changes = await client.system.changes({}, { signal });

          failures = 0;
          setStatus('connected');
          void queryClient.invalidateQueries();

          for await (const change of changes) void invalidateChange(queryClient, change);
        } catch {
          /* Reconnect below; the next connection invalidates everything. */
        }

        if (signal.aborted) return;

        setStatus('reconnecting');
        await wait(Math.min(reconnectDelayMs * 2 ** failures++, maxReconnectDelayMs), signal);
      }
    })();

    return () => controller.abort();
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
