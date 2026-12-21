import type { StaticMessageKey } from '@study/localization';
import type { SyncOutcome, SyncProviderStatus } from '@study/server/api';
import {
  Button,
  DangerDialog,
  ErrorState,
  Loading,
  RetryButton,
  Settings,
  SignInActions,
  Spinner
} from '@study/ui';
import { useState } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { useSync } from './use-sync';
import type { SyncModel } from './use-sync';

const outcomes = {
  pushed: 'SyncPushed',
  pulled: 'SyncPulled',
  nothing: 'SyncNothing',
  conflict: 'SyncConflict'
} as const satisfies Record<SyncOutcome['outcome'], StaticMessageKey>;

/** What to tell the user for a failure the server named; anything else is `SyncFailed`. */
const failures: Partial<Record<string, StaticMessageKey>> = {
  'signin.port_busy': 'SyncConnectPortBusy',
  'sync.unavailable': 'SyncBrowserUnavailable',
  'sync.reconnect_required': 'SyncReconnectRequired',
  'sync.restart_required': 'SyncRestartRequired',
  'backup.recovery_pending': 'SyncRecoveryPending'
};

/** The confirmation for settling a conflict by replacing one side with the other. */
const resolutions = {
  pull: { action: 'SyncUseCloud', title: 'SyncUseCloudTitle', warning: 'SyncUseCloudWarning' },
  push: { action: 'SyncKeepLocal', title: 'SyncKeepLocalTitle', warning: 'SyncKeepLocalWarning' }
} as const satisfies Record<'pull' | 'push', Record<string, StaticMessageKey>>;

type Resolution = keyof typeof resolutions;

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
      {status && !status.capabilities.connect && (
        <Settings.Feedback role="status">{t('SyncBrowserUnavailable')}</Settings.Feedback>
      )}
      {status?.restartRequired && (
        <Settings.Feedback role="status">{t('SyncRestartRequired')}</Settings.Feedback>
      )}
      {status && (
        <Settings.Group>
          {status.providers.map((provider) => (
            <ProviderRow
              key={provider.id}
              model={model}
              provider={provider}
              available={status.capabilities.connect}
            />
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

function ProviderRow({
  model,
  provider,
  available
}: {
  model: SyncModel;
  provider: SyncProviderStatus;
  available: boolean;
}) {
  const [resolving, setResolving] = useState<Resolution>();

  return (
    <Settings.Row title={provider.name} description={useDescription(provider)}>
      {available && <ProviderActions model={model} provider={provider} onResolve={setResolving} />}
      <ResolveDialog
        model={model}
        provider={provider}
        resolution={resolving}
        onClose={() => setResolving(undefined)}
      />
    </Settings.Row>
  );
}

function useDescription(provider: SyncProviderStatus) {
  const { t, date } = useI18n();

  if (!provider.configured) return t('SyncNotConfigured');

  if (!provider.connected) return t('SyncNotConnected');

  if (provider.reconnectRequired) return t('SyncReconnectRequired');

  if (provider.conflict) return t('SyncConflict');

  const synced =
    provider.lastSyncedAt === null
      ? t('SyncNeverSynced')
      : t('SyncLastSynced', { time: date(provider.lastSyncedAt / 1000) });

  return provider.account ? `${provider.account} · ${synced}` : synced;
}

type ActionsProps = {
  model: SyncModel;
  provider: SyncProviderStatus;
  onResolve: (resolution: Resolution) => void;
};

function ProviderActions({ model, provider, onResolve }: ActionsProps) {
  if (!provider.configured) return null;

  if (model.connection.attempt?.provider === provider.id) return <ConsentActions model={model} />;

  if (!provider.connected || provider.reconnectRequired)
    return <ConnectActions model={model} provider={provider} />;

  return <SyncActions model={model} provider={provider} onResolve={onResolve} />;
}

/** While the provider's consent page is open: a spinner, or its link when the popup was blocked. */
function ConsentActions({ model }: { model: SyncModel }) {
  const { t } = useI18n();
  const { connection } = model;

  if (!connection.attempt || !connection.popupBlocked)
    return <Spinner size="md" label={t('SyncWaiting')} />;

  return (
    <SignInActions url={connection.attempt.url} linkLabel={t('SyncOpenConsent')}>
      <Button variant="ghost" disabled={connection.cancelling} onClick={connection.cancel}>
        {t('Cancel')}
      </Button>
    </SignInActions>
  );
}

function ConnectActions({ model, provider }: Omit<ActionsProps, 'onResolve'>) {
  const { t } = useI18n();
  const reconnect = provider.connected && provider.reconnectRequired;

  return (
    <Settings.RowActions>
      {reconnect && <DisconnectButton model={model} provider={provider} />}
      <Button
        variant="outline"
        disabled={model.busy}
        onClick={() => model.connection.start(provider.id)}
      >
        {t(reconnect ? 'SyncReconnect' : 'SyncConnect')}
      </Button>
    </Settings.RowActions>
  );
}

function SyncActions({ model, provider, onResolve }: ActionsProps) {
  const { t } = useI18n();

  return (
    <Settings.RowActions>
      <DisconnectButton model={model} provider={provider} />
      {provider.conflict ? (
        <>
          <Button variant="outline" disabled={model.busy} onClick={() => onResolve('push')}>
            {t(resolutions.push.action)}
          </Button>
          <Button variant="outline" disabled={model.busy} onClick={() => onResolve('pull')}>
            {t(resolutions.pull.action)}
          </Button>
        </>
      ) : (
        <Button
          variant="outline"
          disabled={model.busy}
          onClick={() => void model.syncNow(provider.id)}
        >
          {t(model.syncing === provider.id ? 'SyncSyncing' : 'SyncNow')}
        </Button>
      )}
    </Settings.RowActions>
  );
}

function DisconnectButton({ model, provider }: Omit<ActionsProps, 'onResolve'>) {
  const { t } = useI18n();

  return (
    <Button variant="ghost" disabled={model.busy} onClick={() => model.disconnect(provider.id)}>
      {t('SyncDisconnect')}
    </Button>
  );
}

/** Settles a conflict for one side once the user types the confirmation word. */
function ResolveDialog({
  model,
  provider,
  resolution,
  onClose
}: {
  model: SyncModel;
  provider: SyncProviderStatus;
  resolution: Resolution | undefined;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const copy = resolutions[resolution ?? 'pull'];

  return (
    <DangerDialog
      open={resolution !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t(copy.title)}
      description={t(copy.warning)}
      confirmLabel={t(copy.action)}
      cancelLabel={t('Cancel')}
      pending={model.syncing === provider.id}
      confirmation={{
        identity: `${provider.id}/${resolution ?? ''}`,
        value: t('SyncReplaceConfirmationWord'),
        label: t('DeleteConfirmationInstruction', { word: t('SyncReplaceConfirmationWord') })
      }}
      onConfirm={async () => {
        if (resolution && (await model.syncNow(provider.id, resolution))) onClose();
      }}
    />
  );
}

function SyncFailure({ model }: { model: SyncModel }) {
  const { t } = useI18n();
  const { connection } = model;

  if (!model.error && !connection.error) return null;

  const reason = connection.error ? connection.failure : model.failure;
  const message =
    (reason === undefined ? undefined : failures[reason]) ??
    (connection.error && connection.unsupported ? 'SyncConnectUnsupported' : 'SyncFailed');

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
