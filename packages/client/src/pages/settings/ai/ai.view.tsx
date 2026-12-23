import { isInferenceKeyProvider, chatGptModelIds, LlmModel } from '@study/server/api';
import type { TierSetup } from '@study/server/api';
import { RetryButton, Button, Loading, Settings, SignInActions, Spinner } from '@study/ui';

import { signInNeedsDesktop } from '#client/lib/host.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { ProviderKeyRow } from './provider-settings';
import type { AiSettingsModel, ModelSettings } from './use-ai-settings';

const tiers = [
  { tier: 'tiny', title: 'AiSettingsTiny', description: 'AiSettingsTinyDescription' },
  { tier: 'medium', title: 'AiSettingsMedium', description: 'AiSettingsMediumDescription' },
  { tier: 'smart', title: 'AiSettingsSmart', description: 'AiSettingsSmartDescription' }
] as const;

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

const setupKey = ({ provider, model }: TierSetup) => JSON.stringify([provider, model]);

export function AiModelSettingsView({ model }: { model: ModelSettings }) {
  const { t } = useI18n();

  const account = accountProviders.find(
    (entry) =>
      model.data?.status.signedIn &&
      entry.provider !== 'chatgpt' &&
      entry.provider === model.data.status.provider
  );
  const hasCatalogModels = Object.values(model.catalog ?? {}).some((models) => models.length > 0);
  let choices: { setup: TierSetup; provider: string; model: string; disabled: boolean }[] = [
    {
      setup: { provider: 1 },
      provider: t('AiSettingsChatGpt'),
      model: t('AiSettingsDefaultModel'),
      disabled: !model.data?.status.signedIn
    },
    ...[
      { model: LlmModel.LUNA, label: t('AiSettingsLuna') },
      { model: LlmModel.SOL, label: t('AiSettingsSol') }
    ]
      .filter(({ model: id }) => model.catalog?.['1']?.includes(chatGptModelIds[id]) ?? true)
      .map(({ model: modelId, label }) => ({
        setup: { provider: 1 as const, model: modelId },
        provider: t('AiSettingsChatGpt'),
        model: label,
        disabled: !model.data?.status.signedIn
      })),
    ...(model.catalog?.['1'] ?? []).map((id) => ({
      setup: { provider: 1 as const, model: id },
      provider: t('AiSettingsChatGpt'),
      model: id,
      disabled: !model.data?.status.signedIn
    })),
    ...(model.data?.providers ?? []).flatMap((provider) =>
      (model.catalog?.[provider.id] ?? []).map((id) => ({
        setup: { provider: provider.id, model: id },
        provider: t('AiSettingsProviderBrand', { provider: provider.name }),
        model: id,
        disabled: !provider.configured
      }))
    )
  ];

  if (account) {
    const keyChoices = choices.filter((choice) => isInferenceKeyProvider(choice.setup.provider));

    choices = [
      {
        setup: { provider: 1 },
        provider: t(account.title),
        model: t('AiSettingsDefaultModel'),
        disabled: false
      },
      ...keyChoices
    ];
  }

  const canBrowse = hasCatalogModels || choices.some((option) => !option.disabled);

  return (
    <>
      <AiSettingsStatus model={model} />
      {model.data && (
        <Settings.Section title={t('AiSettingsModels')}>
          <ModelCatalogStatus model={model} />
          <Settings.Group>
            {tiers.map(({ tier, title, description }) => {
              const setup = model.data!.settings[tier];
              const options = new Map(choices.map((option) => [setupKey(option.setup), option]));
              const selected =
                account && !isInferenceKeyProvider(setup.provider)
                  ? setupKey({ provider: 1 })
                  : setupKey(setup);
              const recommended = model.recommendations?.find((entry) => entry.tier === tier);

              if (!options.has(selected)) options.set(selected, savedChoice(model, setup, t));

              return (
                <Settings.SelectRow
                  key={tier}
                  title={t(title)}
                  description={t(description)}
                  value={selected}
                  options={Array.from(options, ([value, option]) => {
                    const { provider, model: id } = option.setup;
                    const fallback =
                      provider === 1 && (tier === 'tiny' ? LlmModel.LUNA : LlmModel.SOL);
                    const suggestion =
                      provider === recommended?.provider
                        ? recommended.model
                        : (model.suggestions?.[String(provider)]?.[tier] ?? fallback);
                    const label =
                      id === suggestion
                        ? t('AiSettingsRecommendedModel', { model: option.model })
                        : option.model;

                    return {
                      value,
                      disabled: option.disabled,
                      label: t('AiSettingsModelOption', { provider: option.provider, model: label })
                    };
                  })}
                  disabled={model.pending || !canBrowse}
                  onValueChange={(value) => {
                    const option = options.get(value);

                    if (option && !option.disabled) model.setSetup(tier, option.setup);
                  }}
                />
              );
            })}
          </Settings.Group>
        </Settings.Section>
      )}
    </>
  );
}

function savedChoice(model: AiSettingsModel, setup: TierSetup, t: ReturnType<typeof useI18n>['t']) {
  const provider = model.data?.providers.find((entry) => entry.id === setup.provider);

  return {
    setup,
    provider:
      typeof setup.provider === 'number'
        ? t('AiSettingsChatGpt')
        : t('AiSettingsProviderBrand', { provider: provider?.name ?? setup.provider }),
    model:
      typeof setup.model === 'number'
        ? chatGptModelIds[setup.model]
        : (setup.model ?? t('AiSettingsChooseModel')),
    disabled:
      typeof setup.provider === 'number'
        ? !model.data?.status.signedIn
        : !setup.model || !provider?.configured
  };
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
