import type { ModelTier } from '@study/server/api';
import {
  Button,
  Dialog,
  Loading,
  ModelPicker,
  RetryButton,
  SearchField,
  Settings
} from '@study/ui';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { providerBrand } from './model-brands.ts';
import { choiceSetup, currentChoice, visibleChoices } from './model-choices.ts';
import type { CurrentChoice, ModelChoice, VisibleChoice } from './model-choices.ts';
import type { AiSettingsModel, ModelSettings } from './use-ai-settings.ts';
import type { ProviderModels } from './use-available-models.ts';

const tiers = [
  {
    tier: 'tiny',
    title: 'AiSettingsTiny',
    description: 'AiSettingsTinyDescription',
    inUse: 'AiModelInUseTiny'
  },
  {
    tier: 'medium',
    title: 'AiSettingsMedium',
    description: 'AiSettingsMediumDescription',
    inUse: 'AiModelInUseMedium'
  },
  {
    tier: 'smart',
    title: 'AiSettingsSmart',
    description: 'AiSettingsSmartDescription',
    inUse: 'AiModelInUseSmart'
  }
] as const;

type Configuration = NonNullable<AiSettingsModel['data']>;

type Current = Record<ModelTier, CurrentChoice | undefined>;

/** Shows the model each kind of work runs on and opens the picker to change it. */
export function TaskModels({
  model,
  data,
  onConnect,
  status
}: {
  model: ModelSettings;
  data: Configuration;
  onConnect?: () => void;
  /** Loading and save errors, repeated in the popup because it covers the page. */
  status: ReactNode;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(0);
  const [tier, setTier] = useState<ModelTier>('tiny');
  const { available } = model;
  const current: Current = {
    tiny: currentChoice(data, available, 'tiny'),
    medium: currentChoice(data, available, 'medium'),
    smart: currentChoice(data, available, 'smart')
  };

  return (
    <>
      {available.length === 0 && (
        <Settings.Group>
          <Settings.Row
            title={t('AiModelNotConnected')}
            description={t('AiModelNotConnectedTasks')}
          >
            {onConnect && <Button onClick={onConnect}>{t('AiModelConnectFirst')}</Button>}
          </Settings.Row>
        </Settings.Group>
      )}
      <Settings.Group>
        {tiers.map((entry) => {
          const choice = current[entry.tier];

          return (
            <Settings.Row
              key={entry.tier}
              title={t(entry.title)}
              description={t(entry.description)}
            >
              <ModelPicker.Trigger
                task={t(entry.title)}
                brand={choice?.brand.brand}
                maker={choice?.brand.maker}
                model={choice?.model.name ?? t('AiModelNone')}
                provider={choice?.provider.name}
                warning={
                  choice?.disconnected && available.length > 0
                    ? t('AiModelDisconnected', { provider: choice.provider.name })
                    : undefined
                }
                onClick={() => {
                  setTier(entry.tier);
                  setOpened(opened + 1);
                  setOpen(true);
                }}
              />
            </Settings.Row>
          );
        })}
      </Settings.Group>
      <Dialog open={open} onOpenChange={setOpen}>
        <PickerPopup
          key={opened}
          model={model}
          tier={tier}
          current={current}
          status={status}
          onTierChange={setTier}
          onConnect={
            onConnect &&
            (() => {
              setOpen(false);
              onConnect();
            })
          }
        />
      </Dialog>
    </>
  );
}

function PickerPopup({
  model,
  tier,
  current,
  status,
  onTierChange,
  onConnect
}: {
  model: ModelSettings;
  tier: ModelTier;
  current: Current;
  status: ReactNode;
  onTierChange: (tier: ModelTier) => void;
  onConnect?: () => void;
}) {
  const { t } = useI18n();
  const { available, recommendations, suggestions, pending, setSetup } = model;
  const advice = useMemo(() => ({ recommendations, suggestions }), [recommendations, suggestions]);
  const [search, setSearch] = useState('');
  const searchField = useRef<HTMLInputElement>(null);
  const [provider, setProvider] = useState<ProviderModels['id']>();
  const [previewed, setPreviewed] = useState<ModelChoice>();
  const filter = available.some(({ id }) => id === provider) ? provider : undefined;
  const chosen = current[tier];
  const choices = useMemo(
    () => visibleChoices(available, { tier, provider: filter, search: search.trim() }, advice),
    [available, filter, search, tier, advice]
  );
  const choose = useCallback(
    (choice: ModelChoice) => {
      if (!pending) setSetup(tier, choiceSetup(choice));
    },
    [pending, setSetup, tier]
  );
  const showAll = () => {
    setSearch('');
    setProvider(undefined);
    // The pressed button goes away, and the dialog would reclaim lost focus a frame later.
    searchField.current?.focus();
  };

  return (
    <ModelPicker.Popup
      title={t('AiModelPickerTitle')}
      closeLabel={t('Close')}
      preview={<Preview choice={previewed ?? chosen} chosen={chosen} tier={tier} />}
    >
      <Tasks
        current={current}
        tier={tier}
        onSelect={(next) => {
          setPreviewed(undefined);
          onTierChange(next);
        }}
      />
      <Tools
        available={available}
        search={search}
        searchField={searchField}
        filter={filter}
        onSearch={setSearch}
        onFilter={setProvider}
      />
      <Results
        available={available}
        choices={choices}
        chosen={chosen?.key}
        tier={tier}
        search={search.trim()}
        filter={filter}
        status={status}
        onPreview={setPreviewed}
        onChoose={choose}
        onShowAll={showAll}
        onConnect={onConnect}
      />
    </ModelPicker.Popup>
  );
}

function Results({
  available,
  choices,
  chosen,
  tier,
  search,
  filter,
  status,
  onPreview,
  onChoose,
  onShowAll,
  onConnect
}: {
  available: readonly ProviderModels[];
  choices: readonly VisibleChoice[];
  chosen?: string;
  tier: ModelTier;
  search: string;
  filter?: ProviderModels['id'];
  status: ReactNode;
  onPreview: (choice: ModelChoice | undefined) => void;
  onChoose: (choice: ModelChoice) => void;
  onShowAll: () => void;
  onConnect?: () => void;
}) {
  const { t } = useI18n();
  const loading = available.some((entry) => entry.loading);

  return (
    <ModelPicker.Results busy={loading}>
      {status}
      <LoadFailures available={available} />
      {choices.length > 0 && (
        <Choices
          choices={choices}
          chosen={chosen}
          label={t(tiers.find((entry) => entry.tier === tier)!.title)}
          revealKey={JSON.stringify([tier, filter, search, loading])}
          onPreview={onPreview}
          onChoose={onChoose}
        />
      )}
      {loading && <Loading label={t('AiModelLoading')} />}
      <NoChoices
        connected={available.length > 0}
        filtered={filter !== undefined || search !== ''}
        visible={choices.length === 0 && !loading}
        onShowAll={onShowAll}
        onConnect={onConnect}
      />
      {available.length > 0 && <ConnectAnother onConnect={onConnect} />}
    </ModelPicker.Results>
  );
}

function Tasks({
  current,
  tier,
  onSelect
}: {
  current: Current;
  tier: ModelTier;
  onSelect: (tier: ModelTier) => void;
}) {
  const { t } = useI18n();

  return (
    <ModelPicker.Tasks label={t('AiSettingsModels')}>
      {tiers.map((entry) => {
        const choice = current[entry.tier];

        return (
          <ModelPicker.Task
            key={entry.tier}
            brand={choice?.brand.brand}
            maker={choice?.brand.maker}
            model={choice?.model.name ?? t('AiModelNone')}
            task={t(entry.title)}
            selected={entry.tier === tier}
            onSelect={() => onSelect(entry.tier)}
          />
        );
      })}
    </ModelPicker.Tasks>
  );
}

function Tools({
  available,
  search,
  searchField,
  filter,
  onSearch,
  onFilter
}: {
  available: readonly ProviderModels[];
  search: string;
  searchField: RefObject<HTMLInputElement | null>;
  filter?: ProviderModels['id'];
  onSearch: (search: string) => void;
  onFilter: (provider: ProviderModels['id'] | undefined) => void;
}) {
  const { t } = useI18n();

  if (available.length === 0) return null;

  return (
    <ModelPicker.Tools>
      <SearchField
        ref={searchField}
        aria-label={t('AiModelSearch')}
        placeholder={t('AiModelSearch')}
        value={search}
        onChange={(event) => onSearch(event.target.value)}
      />
      {available.length > 1 &&
        available.map(({ id, name }) => (
          <ModelPicker.Filter
            key={id}
            {...providerBrand(id, name)}
            selected={filter === id}
            onSelect={() => onFilter(filter === id ? undefined : id)}
          />
        ))}
    </ModelPicker.Tools>
  );
}

/** Kept apart from the preview so pointing at a card does not render hundreds of others. */
const Choices = memo(function Choices({
  choices,
  chosen,
  label,
  revealKey,
  onPreview,
  onChoose
}: {
  choices: readonly VisibleChoice[];
  chosen?: string;
  label: string;
  revealKey: string;
  onPreview: (choice: ModelChoice | undefined) => void;
  onChoose: (choice: ModelChoice) => void;
}) {
  const { t } = useI18n();
  const reachable = choices.find((choice) => choice.key === chosen) ?? choices[0];

  return (
    <ModelPicker.Cards label={label} revealKey={revealKey} onLeave={() => onPreview(undefined)}>
      {choices.map((choice) => (
        <ModelPicker.Card
          key={choice.key}
          {...choice.brand}
          name={choice.model.name}
          note={
            choice.recommended
              ? t('AiModelRecommended', { provider: choice.provider.name })
              : choice.provider.name
          }
          selected={choice.key === chosen}
          tabbable={choice === reachable}
          onPreview={() => onPreview(choice)}
          onSelect={() => onChoose(choice)}
        />
      ))}
    </ModelPicker.Cards>
  );
});

function Preview({
  choice,
  chosen,
  tier
}: {
  choice?: ModelChoice;
  chosen?: CurrentChoice;
  tier: ModelTier;
}) {
  const { t, number, date } = useI18n();
  const task = tiers.find((entry) => entry.tier === tier)!;

  if (!choice)
    return (
      <ModelPicker.Preview name={t('AiModelNone')} description={t(task.description)} facts={[]} />
    );

  const { model, provider, brand } = choice;
  const dollars = (value: number) =>
    number(value, { style: 'currency', currency: 'USD', maximumFractionDigits: 3 });
  const facts = [{ label: t('AiModelRunsOn'), value: provider.name }];

  if (provider.id === 1) facts.push({ label: t('AiModelCost'), value: t('AiModelCostIncluded') });
  else if (model.price)
    facts.push({
      label: t('AiModelCost'),
      value:
        model.price.input === 0 && model.price.output === 0
          ? t('AiModelCostFree')
          : t('AiModelCostTokens', {
              input: dollars(model.price.input),
              output: dollars(model.price.output)
            })
    });

  if (model.released)
    facts.push({
      label: t('AiModelReleased'),
      // Providers give a calendar day or month, so the reader's time zone must not move it.
      value: date(Date.parse(model.released) / 1000, {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC'
      })
    });

  const inUse = choice.key === chosen?.key;

  return (
    <ModelPicker.Preview
      {...brand}
      name={model.name}
      description={model.description}
      facts={facts}
      status={
        inUse
          ? chosen.disconnected
            ? t('AiModelDisconnected', { provider: provider.name })
            : t(task.inUse)
          : undefined
      }
    />
  );
}

/** One provider failing leaves the others usable, so each reports and retries on its own. */
function LoadFailures({ available }: { available: readonly ProviderModels[] }) {
  const { t } = useI18n();

  return available
    .filter((entry) => entry.failed)
    .map((entry) => (
      <Settings.Status
        key={entry.id}
        action={
          <RetryButton
            variant="outline"
            label={t('Retry')}
            disabled={entry.loading}
            onClick={entry.retry}
          />
        }
      >
        {t('AiModelLoadFailed', { provider: entry.name })}
      </Settings.Status>
    ));
}

function ConnectAnother({ onConnect }: { onConnect?: () => void }) {
  const { t } = useI18n();

  return (
    onConnect && (
      <ModelPicker.Connect
        title={t('AiModelConnect')}
        description={t('AiModelConnectDescription')}
        onClick={onConnect}
      />
    )
  );
}

function NoChoices({
  visible,
  connected,
  filtered,
  onShowAll,
  onConnect
}: {
  visible: boolean;
  connected: boolean;
  filtered: boolean;
  onShowAll: () => void;
  onConnect?: () => void;
}) {
  const { t } = useI18n();

  if (!visible) return null;

  if (!connected)
    return (
      <ModelPicker.Empty
        title={t('AiModelNotConnected')}
        description={t('AiModelNotConnectedDescription')}
        action={onConnect && <Button onClick={onConnect}>{t('AiModelConnectFirst')}</Button>}
      />
    );

  if (!filtered) return null;

  return (
    <ModelPicker.Empty
      title={t('AiModelNotFound')}
      description={t('AiModelNotFoundDescription')}
      action={
        <Button variant="outline" onClick={onShowAll}>
          {t('AiModelShowAll')}
        </Button>
      }
    />
  );
}
