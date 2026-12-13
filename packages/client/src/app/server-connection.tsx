import { Button, DangerDialog, RetryButton, ErrorState } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { Activity, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import {
  isLibraryOutdated,
  isOpenElsewhere,
  onWorkerStatusChange,
  orpc,
  startNewLibrary,
  useChangeStreamStatus
} from '#client/lib/api/index.ts';
import { reportServerConnected } from '#client/lib/host.ts';
import { useI18n } from '#client/lib/i18n.tsx';

/**
 * One endpoint outage screen preserves the mounted application and never replays writes. While
 * another tab holds the in-browser database, calls wait and a screen says so instead. When the
 * in-browser library is too old to open, a screen offers to delete it and start a new one.
 */
export function ServerConnection({
  children,
  onReconnect,
  onReload,
  updateAction
}: {
  children: ReactNode;
  onReconnect: () => void;
  /** Loads the page again, so the server worker boots on the library it finds. */
  onReload: () => Promise<void>;
  updateAction?: ReactNode;
}) {
  const { t } = useI18n();
  const elsewhere = useSyncExternalStore(onWorkerStatusChange, isOpenElsewhere);
  const outdated = useSyncExternalStore(onWorkerStatusChange, isLibraryOutdated);
  const health = useQuery(orpc.system.health.queryOptions({ input: {} }));
  const stream = useChangeStreamStatus();
  const connected = stream !== 'reconnecting' && !health.isError;
  const previous = useRef(connected);
  const reported = useRef(false);
  const screen = recoveryScreen({ connected, elsewhere, outdated });
  const healthy = connected && stream === 'connected' && health.data?.workersRunning === true;

  useEffect(() => {
    if (healthy && !reported.current) {
      reported.current = true;
      reportServerConnected();
    }
  }, [healthy]);

  useEffect(() => {
    if (connected && !previous.current) onReconnect();

    previous.current = connected;
  }, [connected, onReconnect]);

  return (
    <>
      <Activity mode={screen ? 'hidden' : 'visible'}>{children}</Activity>
      {screen === 'elsewhere' && (
        <ErrorState
          layout="screen"
          title={t('ServerConnectionElsewhereTitle')}
          description={t('ServerConnectionElsewhereDescription')}
        />
      )}
      {screen === 'outdated' && <OutdatedLibrary onReload={onReload} />}
      {screen === 'outage' && (
        <ErrorState
          layout="screen"
          title={t('ServerConnectionTitle')}
          description={t('ServerConnectionDescription')}
          action={
            <>
              <RetryButton
                label={t('ServerConnectionRetry')}
                aria-busy={health.isFetching}
                onClick={() => void health.refetch()}
              />
              {updateAction}
            </>
          }
        />
      )}
    </>
  );
}

/** The screen that replaces the application, if any; an unopenable library outranks the rest. */
function recoveryScreen(state: { connected: boolean; elsewhere: boolean; outdated: boolean }) {
  if (state.outdated) return 'outdated';

  if (state.elsewhere) return 'elsewhere';

  return state.connected ? undefined : 'outage';
}

/** Nothing is deleted until the person confirms; the reload then boots on an empty library. */
function OutdatedLibrary({ onReload }: { onReload: () => Promise<void> }) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const word = t('DeleteConfirmationWord');

  return (
    <ErrorState
      layout="screen"
      title={t('ServerLibraryOutdatedTitle')}
      description={t('ServerLibraryOutdatedDescription')}
      action={
        <>
          <Button variant="destructive" onClick={() => setConfirming(true)}>
            {t('ServerLibraryStartNew')}
          </Button>
          <DangerDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={t('ServerLibraryStartNewTitle')}
            description={t('ServerLibraryStartNewWarning')}
            confirmLabel={t('ServerLibraryStartNew')}
            cancelLabel={t('Cancel')}
            pending={pending}
            confirmation={{
              identity: 'new-library',
              value: word,
              label: t('DeleteConfirmationInstruction', { word })
            }}
            onConfirm={async () => {
              setPending(true);
              setFailed(false);

              try {
                await startNewLibrary();
                await onReload();
              } catch {
                setFailed(true);
                setPending(false);
              }
            }}
          >
            {failed && <ErrorState layout="callout" title={t('ServerLibraryStartNewFailed')} />}
          </DangerDialog>
        </>
      }
    />
  );
}
