import { RetryButton, Button, Loading, Settings, SignInActions, Spinner } from '@study/ui';

import { signInNeedsDesktop } from '#client/lib/host.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { ModelTiles } from './model-picker.tsx';
import { ProviderKeyRow } from './provider-settings';
import type { AiSettingsModel, ModelSettings } from './use-ai-settings';

const accountProviders = [
  {
    value: '1',
    provider: 'chatgpt',
    title: 'AiSettingsChatGpt',
    description: 'AiSettingsPlanDescription',
    signIn: 'AiSettingsSignIn',
    identity: 'email'
  },
  {
    value: 'huggingface',
    provider: 'huggingface',
    title: 'AiSettingsHuggingFace',
    description: 'AiSettingsHuggingFaceDescription',
    signIn: 'AiSettingsHuggingFaceSignIn',
    identity: 'username'
  },
  {
    value: 'openrouter-signin',
    provider: 'openrouter-signin',
    title: 'AiSettingsOpenRouterAccount',
    description: 'AiSettingsOpenRouterDescription',
    signIn: 'AiSettingsOpenRouterSignIn',
    identity: 'username'
  }
] as const;

type AccountProvider = (typeof accountProviders)[number];

export function AiAccountSettingsView({
  model,
  showHeading = true
}: {
  model: AiSettingsModel;
  showHeading?: boolean;
}) {
  const { t } = useI18n();
  const selectedProvider = model.credentialProvider;
  const provider = model.data?.providers.find((entry) => entry.id === selectedProvider);
  const account = accountProviders.find((entry) => entry.value === selectedProvider);
  const providerOptions = [
    ...accountProviders.map(({ value, title }) => ({ value, label: t(title) })),
    ...(model.data?.providers ?? []).map((entry) => ({
      value: entry.id,
      label: t('AiSettingsProviderBrand', { provider: entry.name })
    }))
  ];

  return (
    <>
      <AiSettingsStatus model={model} />
      {model.data && (
        <Settings.Section title={showHeading ? t('AiSettingsAccount') : undefined}>
          {showHeading && <Settings.Intro>{t('AiSettingsCredentialsIntro')}</Settings.Intro>}
          <Settings.Group>
            <Settings.SelectRow
              title={t('AiSettingsProvider')}
              value={selectedProvider}
              options={providerOptions}
              disabled={model.pending}
              onValueChange={model.selectCredentialProvider}
            />
            {provider && (
              <ProviderKeyRow
                key={provider.id}
                provider={provider}
                pending={model.pending}
                save={model.saveApiKey}
              />
            )}
            {account && <AccountRow model={model} account={account} status={model.data.status} />}
          </Settings.Group>
          <Settings.Intro>{t('AiSettingsApiProvidersDescription')}</Settings.Intro>
        </Settings.Section>
      )}
    </>
  );
}

function AccountRow({
  model,
  account,
  status
}: {
  model: AiSettingsModel;
  account: AccountProvider;
  status: NonNullable<AiSettingsModel['data']>['status'];
}) {
  const { t } = useI18n();
  const connected = status.signedIn && (status.provider ?? 'chatgpt') === account.provider;

  if (!connected && signInNeedsDesktop(account.provider))
    return <DesktopOnlyRow account={account} />;

  const description = connected
    ? (status[account.identity] ?? t('AiSettingsConnected'))
    : t(account.description);
  const action = connected ? model.signOut : () => model.start(account.provider);
  const label = t(connected ? 'AiSettingsSignOut' : account.signIn);

  return (
    <Settings.Row title={t(account.title)} description={description}>
      <AccountActions model={model} label={label} onClick={action} />
    </Settings.Row>
  );
}

/** Offers the app that can complete the sign-in instead of a button that cannot. */
function DesktopOnlyRow({ account }: { account: AccountProvider }) {
  const { t } = useI18n();

  return (
    <Settings.Row title={t(account.title)} description={t('AiSettingsDesktopOnly')}>
      <Button
        variant="outline"
        render={
          <a
            href={t('DesktopDownloadUrl')}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('AiSettingsGetDesktopApp')}
          />
        }
      >
        {t('AiSettingsGetDesktopApp')}
      </Button>
    </Settings.Row>
  );
}

function AccountActions({
  model,
  label,
  onClick
}: {
  model: AiSettingsModel;
  label: string;
  onClick: () => void;
}) {
  const { t } = useI18n();

  if (model.attempt) {
    if (!model.popupBlocked) return <Spinner size="md" label={t('AiSettingsWaiting')} />;

    return (
      <SignInActions url={model.attempt.url} linkLabel={t('AiSettingsOpenSignIn')}>
        <Button variant="ghost" disabled={model.cancelling} onClick={model.cancel}>
          {t('AiSettingsCancelSignIn')}
        </Button>
      </SignInActions>
    );
  }

  return (
    <Button variant="outline" disabled={model.pending} onClick={onClick}>
      {label}
    </Button>
  );
}

export function AiModelSettingsView({
  model,
  onConnect
}: {
  model: ModelSettings;
  onConnect?: () => void;
}) {
  const { t } = useI18n();
  const status = <AiSettingsStatus model={model} />;

  return (
    <>
      {status}
      {model.data && (
        <Settings.Section title={t('AiSettingsModels')}>
          <Settings.Intro>{t('AiModelIntro')}</Settings.Intro>
          <ModelCatalogStatus model={model} />
          <ModelTiles model={model} data={model.data} status={status} onConnect={onConnect} />
        </Settings.Section>
      )}
    </>
  );
}

function ModelCatalogStatus({ model }: { model: ModelSettings }) {
  const { t } = useI18n();

  if (!model.catalogError) return null;

  return (
    <Settings.Status
      action={
        <RetryButton
          variant="outline"
          label={t('Retry')}
          disabled={model.refreshing}
          onClick={model.retryCatalog}
        />
      }
    >
      {t('AiSettingsCatalogFailed')}
    </Settings.Status>
  );
}

/** Both focused sections retain loading, save errors and recovery without coupling their controls. */
function AiSettingsStatus({ model }: { model: AiSettingsModel }) {
  const { t } = useI18n();

  return (
    <>
      {model.loading && <Loading label={t('LoadingSettings')} />}
      {model.error && (
        <Settings.Status
          action={
            <RetryButton
              variant="outline"
              onClick={model.retry}
              disabled={model.pending}
              label={t('Retry')}
            />
          }
        >
          {t(model.signInUnsupported ? 'AiSettingsSignInLocalOnly' : 'AiSettingsFailed')}
        </Settings.Status>
      )}
    </>
  );
}
