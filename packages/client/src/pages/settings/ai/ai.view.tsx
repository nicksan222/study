import { RetryButton, Button, Loading, Settings, SignInActions, Spinner } from '@study/ui';
import type { RefObject } from 'react';

import { signInNeedsDesktop } from '#client/lib/host.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { connectedAccount } from './connected-providers.ts';
import { TaskModels } from './model-picker.tsx';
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

type Configuration = NonNullable<AiSettingsModel['data']>;

/** Connects a provider first; the models its tasks can run on follow on the same page. */
export function AiSettingsView({ model }: { model: ModelSettings }) {
  const { t } = useI18n();
  const status = <AiSettingsStatus model={model} />;

  return (
    <>
      {status}
      {model.data && (
        <>
          <Settings.Section title={t('AiSettingsAccount')}>
            <Settings.Intro>{t('AiSettingsCredentialsIntro')}</Settings.Intro>
            <ProviderControls model={model} data={model.data} controlRef={model.providerControl} />
          </Settings.Section>
          <Settings.Section title={t('AiSettingsModels')}>
            {model.available.length === 0 ? (
              <Settings.Empty title={t('AiModelNotConnected')}>
                {t('AiModelNotConnectedDescription')}
              </Settings.Empty>
            ) : (
              <>
                <Settings.Intro>{t('AiModelIntro')}</Settings.Intro>
                <ModelCatalogStatus model={model} />
                <TaskModels model={model} data={model.data} status={status} />
              </>
            )}
          </Settings.Section>
        </>
      )}
    </>
  );
}

export function AiAccountSettingsView({ model }: { model: AiSettingsModel }) {
  return (
    <>
      <AiSettingsStatus model={model} />
      {model.data && (
        <Settings.Section>
          <ProviderControls model={model} data={model.data} />
        </Settings.Section>
      )}
    </>
  );
}

/** Chooses one provider at a time and connects or disconnects it. */
function ProviderControls({
  model,
  data,
  controlRef
}: {
  model: AiSettingsModel;
  data: Configuration;
  controlRef?: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useI18n();
  const signedInAccount = connectedAccount(data)?.id;
  const connection = (connected: boolean) =>
    connected ? { detail: t('AiSettingsConnected') } : {};
  const selectedProvider = model.credentialProvider;
  const provider = data.providers.find((entry) => entry.id === selectedProvider);
  const account = accountProviders.find((entry) => entry.value === selectedProvider);
  const providerOptions = [
    ...accountProviders.map(({ value, title }) => ({
      value,
      label: t(title),
      ...connection(value === String(signedInAccount))
    })),
    ...data.providers.map((entry) => ({
      value: entry.id,
      label: entry.name,
      ...connection(entry.configured)
    }))
  ];

  return (
    <>
      <Settings.Group>
        <Settings.SelectRow
          ref={controlRef}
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
        {account && <AccountRow model={model} account={account} status={data.status} />}
      </Settings.Group>
      {provider && <Settings.Intro>{t('AiSettingsApiProvidersDescription')}</Settings.Intro>}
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
  status: Configuration['status'];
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

/** Loading, save errors and recovery, wherever provider or model controls appear. */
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
