import { chatGptModelIds, LlmModel } from '@study/server/api';
import type { TierSetup } from '@study/server/api';
import { RetryButton, Button, Loading, Settings, SignInActions, Spinner } from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';

import { ProviderKeyRow } from './provider-settings';
import type { AiSettingsModel } from './use-ai-settings';

const tiers = [
  { tier: 'tiny', title: 'AiSettingsTiny', description: 'AiSettingsTinyDescription' },
  { tier: 'medium', title: 'AiSettingsMedium', description: 'AiSettingsMediumDescription' },
  { tier: 'smart', title: 'AiSettingsSmart', description: 'AiSettingsSmartDescription' }
] as const;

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
  const providerOptions = [
    { value: '1', label: t('AiSettingsChatGpt') },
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
            {provider ? (
              <ProviderKeyRow
                key={provider.id}
                provider={provider}
                pending={model.pending}
                save={model.saveApiKey}
              />
            ) : (
              <Settings.Row
                title={t('AiSettingsChatGpt')}
                description={
                  model.data.status.signedIn
                    ? (model.data.status.email ?? t('AiSettingsConnected'))
                    : t('AiSettingsPlanDescription')
                }
              >
                <AccountActions model={model} />
              </Settings.Row>
            )}
          </Settings.Group>
          <Settings.Intro>{t('AiSettingsApiProvidersDescription')}</Settings.Intro>
        </Settings.Section>
      )}
    </>
  );
}

function AccountActions({ model }: { model: AiSettingsModel }) {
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

  const signedIn = model.data?.status.signedIn;

  return (
    <Button
      variant="outline"
      disabled={model.pending}
      onClick={signedIn ? model.signOut : model.start}
    >
      {t(signedIn ? 'AiSettingsSignOut' : 'AiSettingsSignIn')}
    </Button>
  );
}

const setupKey = ({ provider, model }: TierSetup) => JSON.stringify([provider, model]);

export function AiModelSettingsView({
  model,
  refreshFailed,
  refreshing,
  retryRefresh
}: {
  model: AiSettingsModel;
  refreshFailed?: boolean;
  refreshing?: boolean;
  retryRefresh?: () => void;
}) {
  const { t } = useI18n();
  const hasCatalogModels = Object.values(model.catalog ?? {}).some((models) => models.length > 0);
  const choices: { setup: TierSetup; provider: string; model: string; disabled: boolean }[] = [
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
  const canBrowse = hasCatalogModels || choices.some((option) => !option.disabled);

  return (
    <>
      <AiSettingsStatus model={model} />
      {model.data && (
        <Settings.Section title={t('AiSettingsModels')}>
          <ModelCatalogStatus
            model={model}
            refreshFailed={refreshFailed}
            refreshing={refreshing}
            retryRefresh={retryRefresh}
          />
          <Settings.Group>
            {tiers.map(({ tier, title, description }) => {
              const setup = model.data!.settings[tier];
              const options = new Map(choices.map((option) => [setupKey(option.setup), option]));
              const selected = setupKey(setup);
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

function ModelCatalogStatus({
  model,
  refreshFailed,
  refreshing,
  retryRefresh
}: {
  model: AiSettingsModel;
  refreshFailed?: boolean;
  refreshing?: boolean;
  retryRefresh?: () => void;
}) {
  const { t } = useI18n();

  if (!refreshFailed && !model.catalogError) return null;

  return (
    <Settings.Status
      action={
        <RetryButton
          variant="outline"
          label={t('Retry')}
          disabled={refreshing}
          onClick={retryRefresh ?? model.retryCatalog}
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
