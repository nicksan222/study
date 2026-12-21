import type { StaticMessageKey } from '@study/localization';
import type { SyncOutcome, SyncProviderStatus } from '@study/server/api';
import {
  Button,
  ErrorState,
  Loading,
  RetryButton,
  Settings,
  SignInActions,
  Spinner
} from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';

import { useSync } from './use-sync';
import type { SyncModel } from './use-sync';

/** Display names of known providers; any other registered provider appears under its id. */
const providerNames: Partial<Record<string, StaticMessageKey>> = { dropbox: 'SyncDropbox' };

const outcomes = {
  pushed: 'SyncPushed',
  pulled: 'SyncPulled',
  nothing: 'SyncNothing',
  conflict: 'SyncConflict'
} as const satisfies Record<SyncOutcome['outcome'], StaticMessageKey>;

export function SyncSettings() {
  const model = useSync();
  const { t } = useI18n();
  const status = model.status.data;

  return (
    <Settings.Section title={t('SyncTitle')}>
      <Settings.Intro>{t('SyncIntro')}</Settings.Intro>
      {model.status.isPending && <Loading label={t('LoadingSettings')} layout="panel" />}
      {model.status.isError && (
        <ErrorState
          title={t('SyncLoadFailed')}
          action={<RetryButton label={t('Retry')} onClick={model.retry} />}
        />
      )}
      {status?.restartRequired && (
        <Settings.Feedback role="status">{t('SyncRestartRequired')}</Settings.Feedback>
      )}
      {status && (
        <Settings.Group>
          {status.providers.map((provider) => (
            <ProviderRow key={provider.id} model={model} provider={provider} />
          ))}
        </Settings.Group>
      )}
      {status?.providers.length === 0 && <Settings.Empty>{t('SyncNoProviders')}</Settings.Empty>}
      <Settings.Feedback role="status" aria-live="polite">
        {model.outcome && t(outcomes[model.outcome])}
      </Settings.Feedback>
      <SyncFailure model={model} />
    </Settings.Section>
  );
}

function ProviderRow({ model, provider }: { model: SyncModel; provider: SyncProviderStatus }) {
  const { t } = useI18n();
  const name = providerNames[provider.id];

  return (
    <Settings.Row title={name ? t(name) : provider.id} description={useDescription(provider)}>
      <ProviderActions model={model} provider={provider} />
    </Settings.Row>
  );
}

function useDescription(provider: SyncProviderStatus) {
  const { t, date } = useI18n();

  if (!provider.configured) return t('SyncNotConfigured');

  if (!provider.connected) return t('SyncNotConnected');

  if (provider.conflict) return t('SyncConflict');

  const synced =
    provider.lastSyncedAt === null
      ? t('SyncNeverSynced')
      : t('SyncLastSynced', { time: date(provider.lastSyncedAt / 1000) });

  return provider.account ? `${provider.account} · ${synced}` : synced;
}

function ProviderActions({ model, provider }: { model: SyncModel; provider: SyncProviderStatus }) {
  const { t } = useI18n();
  const { connection } = model;

  if (!provider.configured) return null;

  if (connection.attempt?.provider === provider.id) {
    if (!connection.popupBlocked) return <Spinner size="md" label={t('SyncWaiting')} />;

    return (
      <SignInActions url={connection.attempt.url} linkLabel={t('SyncOpenConsent')}>
        <Button variant="ghost" disabled={connection.cancelling} onClick={connection.cancel}>
          {t('Cancel')}
        </Button>
      </SignInActions>
    );
  }

  if (!provider.connected)
    return (
      <Button variant="outline" disabled={model.busy} onClick={() => connection.start(provider.id)}>
        {t('SyncConnect')}
      </Button>
    );

  return (
    <Settings.RowActions>
      <Button variant="ghost" disabled={model.busy} onClick={() => model.disconnect(provider.id)}>
        {t('SyncDisconnect')}
      </Button>
      <Button variant="outline" disabled={model.busy} onClick={() => model.syncNow(provider.id)}>
        {t(model.syncing === provider.id ? 'SyncSyncing' : 'SyncNow')}
      </Button>
    </Settings.RowActions>
  );
}

function SyncFailure({ model }: { model: SyncModel }) {
  const { t } = useI18n();
  const { connection } = model;

  if (!model.error && !connection.error) return null;

  const message = connection.unsupported
    ? 'SyncConnectUnsupported'
    : connection.portBusy
      ? 'SyncConnectPortBusy'
      : model.transferUnsupported
        ? 'SyncTransferUnsupported'
        : 'SyncFailed';

  return (
    <Settings.Status
      action={
        <RetryButton
          variant="outline"
          disabled={model.busy}
          label={t('Retry')}
          onClick={model.retry}
        />
      }
    >
      {t(message)}
    </Settings.Status>
  );
}
