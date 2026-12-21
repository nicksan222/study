import type { SyncConnectAttempt, SyncOutcome } from '@study/server/api';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { prepareSignInBrowser } from '#client/lib/host.ts';
import type { SignInBrowser } from '#client/lib/host.ts';

/** Reads every registered sync provider and runs one connection or transfer at a time. */
export function useSync() {
  const status = useQuery(orpc.sync.status.queryOptions({ input: {} }));
  const connection = useConnection();
  const transfer = useMutation(orpc.sync.syncNow.mutationOptions());
  const disconnect = useMutation(orpc.sync.disconnect.mutationOptions());
  const [outcome, setOutcome] = useState<SyncOutcome['outcome']>();

  return {
    status,
    connection,
    outcome,
    syncing: transfer.isPending ? transfer.variables.provider : undefined,
    busy: connection.busy || transfer.isPending || disconnect.isPending,
    /** Why the last transfer or disconnection failed, when the server named a reason. */
    failure: reasonOf(transfer.error ?? disconnect.error),
    error: transfer.isError || disconnect.isError,
    retry: () => {
      transfer.reset();
      disconnect.reset();
      connection.reset();
      void status.refetch();
    },
    /** `resolve` settles a conflict by replacing the other side; resolves once it is done. */
    syncNow: async (provider: string, resolve?: 'pull' | 'push') => {
      setOutcome(undefined);

      try {
        const value = await transfer.mutateAsync(resolve ? { provider, resolve } : { provider });

        setOutcome(value.outcome);

        return true;
      } catch {
        return false;
      }
    },
    disconnect: (provider: string) => {
      setOutcome(undefined);
      void disconnect.mutateAsync({ provider }).catch(() => {});
    }
  };
}

export type SyncModel = ReturnType<typeof useSync>;

/**
 * Opens the provider's consent page and waits for the server to receive its redirect; an attempt
 * the page abandons is cancelled so the server stops listening for it.
 */
function useConnection() {
  const [attempt, setAttempt] = useState<SyncConnectAttempt & { provider: string }>();
  const [popupBlocked, setPopupBlocked] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  const page = useRef<SignInBrowser | undefined>(undefined);
  const owned = useRef<string | undefined>(undefined);
  // Each connection or cancellation starts a new generation; a superseded one changes nothing.
  const generation = useRef(0);
  const begin = useMutation(orpc.sync.beginConnect.mutationOptions());
  const complete = useMutation(orpc.sync.completeConnect.mutationOptions());
  const cancel = useMutation(orpc.sync.cancelConnect.mutationOptions());

  function abandon() {
    const attemptId = owned.current;

    generation.current += 1;
    owned.current = undefined;
    page.current?.close();
    page.current = undefined;
    setAttempt(undefined);

    if (attemptId) void cancel.mutateAsync({ attemptId }).catch(() => {});
  }

  const leave = useEffectEvent(abandon);

  useEffect(() => leave, []);

  async function connect(provider: string) {
    const current = (generation.current += 1);
    const browser = prepareSignInBrowser();
    const live = () => generation.current === current;

    page.current = browser;

    try {
      const value = await begin.mutateAsync({ provider });

      if (!live()) {
        await cancel.mutateAsync({ attemptId: value.attemptId });

        return;
      }

      owned.current = value.attemptId;
      setAttempt({ ...value, provider });
      setPopupBlocked(!(await browser.open(value.url)));
      await complete.mutateAsync({ attemptId: value.attemptId });
    } catch (error) {
      // Cancelling fails the pending completion on purpose; only the live attempt reports.
      if (live()) {
        setFailure(error);
        abandon();
      }
    } finally {
      browser.close();

      if (live()) {
        owned.current = undefined;
        page.current = undefined;
        setAttempt(undefined);
      }
    }
  }

  return {
    attempt,
    popupBlocked,
    busy: begin.isPending || attempt !== undefined,
    cancelling: cancel.isPending,
    unsupported: isUnsupported(failure),
    failure: reasonOf(failure),
    error: failure !== undefined,
    reset: () => setFailure(undefined),
    start: (provider: string) => {
      setFailure(undefined);
      setPopupBlocked(false);
      void connect(provider);
    },
    cancel: abandon
  };
}

function reasonOf(error: unknown): string | undefined {
  return typeof error === 'object' &&
    error !== null &&
    'reason' in error &&
    typeof error.reason === 'string'
    ? error.reason
    : undefined;
}

function isUnsupported(error: unknown) {
  return (
    typeof error === 'object' && error !== null && 'kind' in error && error.kind === 'unsupported'
  );
}
