import { RetryButton, ErrorState } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { Activity, useEffect, useRef, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import {
  isOpenElsewhere,
  onOpenElsewhereChange,
  orpc,
  useChangeStreamStatus
} from '#client/lib/api/index.ts';
import { reportServerConnected } from '#client/lib/host.ts';
import { useI18n } from '#client/lib/i18n.tsx';

/**
 * One endpoint outage screen preserves the mounted application and never replays writes. While
 * another tab holds the in-browser database, calls wait and a screen says so instead.
 */
export function ServerConnection({
  children,
  onReconnect,
  onReload,
  updateAction
}: {
  children: ReactNode;
  onReconnect: () => void;
  onReload?: () => Promise<void>;
  updateAction?: ReactNode;
}) {
  const { t } = useI18n();
  const elsewhere = useSyncExternalStore(onOpenElsewhereChange, isOpenElsewhere);
  const health = useQuery(orpc.system.health.queryOptions({ input: {} }));
  const stream = useChangeStreamStatus();
  const connected = stream !== 'reconnecting' && !health.isError;
  const previous = useRef(connected);
  const reported = useRef(false);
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
      <Activity mode={connected && !elsewhere ? 'visible' : 'hidden'}>{children}</Activity>
      {elsewhere && (
        <ErrorState
          layout="screen"
          title={t('ServerConnectionElsewhereTitle')}
          description={t('ServerConnectionElsewhereDescription')}
        />
      )}
      {!connected && !elsewhere && (
        <ErrorState
          layout="screen"
          title={t('ServerConnectionTitle')}
          description={t('ServerConnectionDescription')}
          action={
            <>
              <RetryButton
                label={t('ServerConnectionRetry')}
                aria-busy={health.isFetching}
                onClick={() =>
                  void (import.meta.env.MODE === 'worker' && onReload
                    ? onReload()
                    : health.refetch())
                }
              />
              {updateAction}
            </>
          }
        />
      )}
    </>
  );
}
