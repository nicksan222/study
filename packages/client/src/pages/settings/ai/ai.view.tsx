import { InfoIcon } from '@study/icons';
import type { ModelTier } from '@study/server/api';
import {
  RetryButton,
  Button,
  Loading,
  Notice,
  NoticeAction,
  Settings,
  SignInActions,
  Spinner
} from '@study/ui';
import type { ReactNode } from 'react';

import { accountState } from '#client/lib/ai-setup.ts';
import type { AccountState } from '#client/lib/ai-setup.ts';
import { signInNeedsDesktop } from '#client/lib/host.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { blockedAccount, connectedAccount, firstBlockedTask } from './connected-providers.ts';
import { ModelPickerState, TaskModels } from './model-picker.tsx';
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
    <ModelPickerState>
      {(picker) => (
        <>
          {status}
          {model.data && (
            <>
              <Settings.Section title={t('AiSettingsAccount')}>
                <Settings.Intro>{t('AiSettingsCredentialsIntro')}</Settings.Intro>
                <ProviderControls model={model} data={model.data} onChooseModel={picker.show} />
              </Settings.Section>
              <Settings.Section title={t('AiSettingsModels')}>
                {model.available.length === 0 ? (
                  <NoModels data={model.data} />
                ) : (
                  <>
                    <Settings.Intro>{t('AiModelIntro')}</Settings.Intro>
                    <ModelCatalogStatus model={model} />
                    <TaskModels model={model} data={model.data} picker={picker} status={status} />
                  </>
                )}
              </Settings.Section>
            </>
          )}
        </>
      )}
    </ModelPickerState>
  );
}

/**
 * Connects a provider on first run. An account brings its own models; a key runs nothing until
 * a model is chosen, so the tasks follow only then.
 */
export function AiAccountSettingsView({ model }: { model: ModelSettings }) {
  const { t } = useI18n();
  const status = <AiSettingsStatus model={model} />;

  return (
    <ModelPickerState>
      {(picker) => (
        <>
          {status}
          {model.data && (
            <Settings.Section>
              <ProviderControls model={model} data={model.data} onChooseModel={picker.show} />
            </Settings.Section>
          )}
          {model.data && model.available.length > 0 && !connectedAccount(model.data) && (
            <Settings.Section title={t('AiSettingsModels')}>
              <TaskModels model={model} data={model.data} picker={picker} status={status} />
            </Settings.Section>
          )}
        </>
      )}
    </ModelPickerState>
  );
}

/** Says why there is nothing to choose from: no provider, or an account that stopped working. */
function NoModels({ data }: { data: Configuration }) {
  const { t } = useI18n();
  const blocked = blockedAccount(data);

  if (!blocked)
    return (
      <Settings.Empty title={t('AiModelNotConnected')}>
        {t('AiModelNotConnectedDescription')}
      </Settings.Empty>
    );

  return blocked.state === 'plan-off' ? (
    <Settings.Empty title={t('AiModelPlanOff')}>{t('AiModelPlanOffDescription')}</Settings.Empty>
  ) : (
    <Settings.Empty title={t('AiModelExpired', { provider: blocked.name })}>
      {t('AiModelExpiredDescription')}
    </Settings.Empty>
  );
}

const connectionDetails = {
  connected: 'AiSettingsConnected',
  'plan-off': 'AiSettingsPlanOff',
  expired: 'AiSettingsExpired'
} as const;

/** Chooses one provider at a time and connects or disconnects it. */
function ProviderControls({
  model,
  data,
  onChooseModel
}: {
  model: ModelSettings;
  data: Configuration;
  onChooseModel: (tier: ModelTier) => void;
}) {
  const { t } = useI18n();
  const connection = (state: AccountState) =>
    state === 'signed-out' ? {} : { detail: t(connectionDetails[state]) };
  const selectedProvider = model.credentialProvider;
  const provider = data.providers.find((entry) => entry.id === selectedProvider);
  const account = accountProviders.find((entry) => entry.value === selectedProvider);
  const providerOptions = [
    ...accountProviders.map(({ value, provider: id, title }) => ({
      value,
      label: t(title),
      ...connection(accountState(data.status, id))
    })),
    ...data.providers.map((entry) => ({
      value: entry.id,
      label: entry.name,
      ...connection(entry.configured ? 'connected' : 'signed-out')
    }))
  ];

  return (
    <>
      <Settings.Group>
        <Settings.SelectRow
          ref={model.providerControl}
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
      {provider?.configured && (
        <KeyNextStep provider={provider} data={data} onChooseModel={onChooseModel} />
      )}
      {provider && <Settings.Intro>{t('AiSettingsApiProvidersDescription')}</Settings.Intro>}
    </>
  );
}

/** A saved key runs nothing by itself, so the next step stands beside it. */
function KeyNextStep({
  provider,
  data,
  onChooseModel
}: {
  provider: Configuration['providers'][number];
  data: Configuration;
  onChooseModel: (tier: ModelTier) => void;
}) {
  const { t } = useI18n();
  const blocked = firstBlockedTask(data);
  const used = Object.values(data.settings).some((setup) => setup.provider === provider.id);

  if (used && !blocked) return null;

  return (
    <Notice
      tone={blocked ? 'warning' : 'neutral'}
      icon={<InfoIcon />}
      action={
        <NoticeAction aria-haspopup="dialog" onClick={() => onChooseModel(blocked ?? 'tiny')}>
          {t('AiModelChoose')}
        </NoticeAction>
      }
    >
      {used ? t('AiModelTasksBlocked') : t('AiModelKeyUnused', { provider: provider.name })}
    </Notice>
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
  const state = accountState(status, account.provider);
  const signOut = (
    <Button variant="outline" disabled={model.pending} onClick={model.signOut}>
      {t('AiSettingsSignOut')}
    </Button>
  );

  if (state === 'connected')
    return (
      <Settings.Row
        title={t(account.title)}
        description={status[account.identity] ?? t('AiSettingsConnected')}
      >
        <AccountActions model={model}>{signOut}</AccountActions>
      </Settings.Row>
    );

  const needsDesktop = signInNeedsDesktop(account.provider);

  if (state === 'plan-off')
    return (
      <Settings.Row title={t(account.title)} description={t('AiSettingsPlanOffDescription')}>
        <AccountActions model={model}>
          <Settings.RowActions>
            {needsDesktop ? (
              <DesktopAppLink />
            ) : (
              <Button disabled={model.pending} onClick={() => model.start(account.provider, true)}>
                {t('AiSettingsAllowPlan')}
              </Button>
            )}
            {signOut}
          </Settings.RowActions>
        </AccountActions>
      </Settings.Row>
    );

  if (needsDesktop)
    return (
      <Settings.Row title={t(account.title)} description={t('AiSettingsDesktopOnly')}>
        <DesktopAppLink />
      </Settings.Row>
    );

  return (
    <Settings.Row
      title={t(account.title)}
      description={t(state === 'expired' ? 'AiSettingsExpiredDescription' : account.description)}
    >
      <AccountActions model={model}>
        <Button
          variant={state === 'expired' ? 'default' : 'outline'}
          disabled={model.pending}
          onClick={() => model.start(account.provider)}
        >
          {t(account.signIn)}
        </Button>
      </AccountActions>
    </Settings.Row>
  );
}

/** Offers the app that can complete the sign-in instead of a button that cannot. */
function DesktopAppLink() {
  const { t } = useI18n();

  return (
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
  );
}

/** The row's own actions, or the progress of the sign-in they started. */
function AccountActions({ model, children }: { model: AiSettingsModel; children: ReactNode }) {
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

  return children;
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

function aiSettingsError({ signInUnsupported, unreadable }: AiSettingsModel) {
  if (signInUnsupported) return 'AiSettingsSignInLocalOnly';

  return unreadable ? 'AiReadinessUnavailable' : 'AiSettingsFailed';
}

/** Loading, read and save errors and recovery, wherever provider or model controls appear. */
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
          {t(aiSettingsError(model))}
        </Settings.Status>
      )}
    </>
  );
}
