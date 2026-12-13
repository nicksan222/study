import { Button, Input, Loading, RetryButton, Settings } from '@study/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

const descriptions = {
  syncing: 'TursoSyncing',
  retrying: 'TursoRetrying',
  paused: 'TursoPaused',
  connected: 'TursoConnected'
} as const;

export function TursoSettings() {
  const { t } = useI18n();
  const status = useQuery(orpc.settings.tursoStatus.queryOptions({ input: {} }));
  const disconnect = useMutation(orpc.settings.disconnectTurso.mutationOptions());
  const state = status.data;

  if (status.isPending) return <Loading label={t('LoadingSettings')} />;

  if (!state)
    return (
      <Settings.Status
        action={
          <RetryButton variant="outline" onClick={() => void status.refetch()} label={t('Retry')} />
        }
      >
        {t('TursoStatusError')}
      </Settings.Status>
    );

  if (state.status === 'onboarding') return null;

  return (
    <Settings.Section title={t('TursoSync')}>
      {state.status === 'unavailable' && <Settings.Status>{t('TursoUnavailable')}</Settings.Status>}
      {state.status === 'invalid_replica' && (
        <Settings.Status>{t('TursoInvalidReplica')}</Settings.Status>
      )}
      {state.status === 'disconnected' && (
        <Connect database={state.database} refresh={() => void status.refetch()} />
      )}
      {'hostname' in state && (
        <Settings.Group>
          <Settings.Row title={state.hostname} description={t(descriptions[state.status])}>
            <Button
              variant="outline"
              disabled={disconnect.isPending}
              onClick={() => disconnect.mutate({}, { onSettled: () => void status.refetch() })}
            >
              {t('TursoDisconnect')}
            </Button>
          </Settings.Row>
          {disconnect.isError && <Settings.Status>{t('TursoDisconnectError')}</Settings.Status>}
        </Settings.Group>
      )}
    </Settings.Section>
  );
}

function Connect({ database, refresh }: { database: string; refresh: () => void }) {
  const { t } = useI18n();
  const [key, setKey] = useState('');
  const [hostname, setHostname] = useState<string>();
  const [failed, setFailed] = useState(false);
  const connect = useMutation({
    ...orpc.settings.connectTurso.mutationOptions(),
    gcTime: 0,
    retry: false
  });

  function clear() {
    setHostname(undefined);
    setKey('');
    setFailed(false);
  }

  function submit() {
    if (!key.trim() || connect.isPending) return;

    setFailed(false);
    connect.mutate(
      { accessToken: key.trim(), confirmedHostname: hostname },
      {
        onSuccess(result) {
          if (result.status === 'confirmation_required') setHostname(result.hostname);
          else clear();
        },
        onError() {
          clear();
          setFailed(true);
        },
        onSettled() {
          connect.reset();
          refresh();
        }
      }
    );
  }

  return (
    <Settings.Group>
      <Settings.Row
        title={hostname ?? t('TursoPlatformKey')}
        description={
          hostname ? t('TursoConfirmDescription') : t('TursoConnectDescription', { database })
        }
      >
        <Settings.Form
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {hostname ? (
            <Button type="button" disabled={connect.isPending} variant="outline" onClick={clear}>
              {t('Cancel')}
            </Button>
          ) : (
            <Input
              type="password"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-label={t('TursoPlatformKey')}
              disabled={connect.isPending}
              value={key}
              onChange={(event) => setKey(event.target.value)}
            />
          )}
          <Button type="submit" variant="outline" disabled={connect.isPending || !key.trim()}>
            {t(connect.isPending ? 'TursoConnecting' : hostname ? 'TursoConfirm' : 'TursoConnect')}
          </Button>
        </Settings.Form>
      </Settings.Row>
      {failed && <Settings.Status>{t('TursoConnectError')}</Settings.Status>}
    </Settings.Group>
  );
}
