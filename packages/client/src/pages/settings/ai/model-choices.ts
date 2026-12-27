import { chatGptModelIds, isInferenceKeyProvider, LlmModel } from '@study/server/api';
import type { AvailableModel, ModelTier, TierSetup } from '@study/server/api';

import type { AiConfiguration } from '#client/lib/ai-settings.queries.ts';

import { accountName, connectedAccount } from './connected-providers.ts';
import type { ConnectedProvider } from './connected-providers.ts';
import { modelBrand, providerBrand } from './model-brands.ts';
import type { ModelBrand } from './model-brands.ts';
import type { ProviderModels } from './use-available-models.ts';

export interface ModelChoice {
  key: string;
  provider: ConnectedProvider;
  model: AvailableModel;
  brand: ModelBrand;
}

/** What a task runs now: a listed model, or the saved one when no provider lists it. */
export interface CurrentChoice extends ModelChoice {
  /** The provider was disconnected after this model was chosen. */
  disconnected: boolean;
}

const choiceKey = (provider: 1 | string, model: string) => JSON.stringify([provider, model]);

const chatGptDefault = (tier: ModelTier) => (tier === 'tiny' ? LlmModel.LUNA : LlmModel.SOL);

function choice(provider: ConnectedProvider, model: AvailableModel): ModelChoice {
  // OpenRouter writes "Maker: Model"; the card already shows the maker.
  const [, maker, name = model.name] =
    (model.id.includes('/') && /^([^:]+): (.+)$/.exec(model.name)) || [];

  return {
    key: choiceKey(provider.id, model.id),
    provider,
    model: { ...model, name },
    brand: modelBrand(model.id, providerBrand(provider.id, provider.name), maker)
  };
}

export const modelChoices = (listings: readonly ProviderModels[]): ModelChoice[] =>
  listings.flatMap((listing) => listing.models.map((model) => choice(listing, model)));

const modelId = (model: TierSetup['model']) =>
  typeof model === 'number' ? chatGptModelIds[model] : (model ?? undefined);

/** A task's API key runs it; any other task runs on the signed-in account. */
function runningProvider(data: AiConfiguration, tier: ModelTier): ConnectedProvider['id'] {
  const { provider } = data.settings[tier];

  return isInferenceKeyProvider(provider) ? provider : (connectedAccount(data)?.id ?? provider);
}

function savedModel(
  data: AiConfiguration,
  tier: ModelTier,
  id: ConnectedProvider['id'],
  connected: boolean
) {
  const setup = data.settings[tier];
  const saved = setup.provider === id ? setup.model : undefined;

  // Every task starts on a ChatGPT role, so without ChatGPT a role is not a choice anyone made.
  if (id === 1 && !connected && typeof saved !== 'string') return undefined;

  return modelId(saved) ?? (id === 1 ? chatGptModelIds[chatGptDefault(tier)] : undefined);
}

const providerName = (data: AiConfiguration, id: ConnectedProvider['id']) =>
  data.providers.find((entry) => entry.id === id)?.name ?? accountName(id) ?? String(id);

/** The name of a model no provider lists. ChatGPT's IDs spell out their names: `gpt-6-luna`. */
function unlistedName(id: ConnectedProvider['id'], model: string) {
  const name = model.slice(model.lastIndexOf('/') + 1);

  if (id !== 1) return name;

  return name
    .replace(/^gpt-/, 'GPT-')
    .replace(/-([a-z])/g, (_, letter: string) => ` ${letter.toUpperCase()}`);
}

export function currentChoice(
  data: AiConfiguration,
  listings: readonly ProviderModels[],
  tier: ModelTier
): CurrentChoice | undefined {
  const id = runningProvider(data, tier);
  const listing = listings.find((entry) => entry.id === id);
  const model = savedModel(data, tier, id, listing !== undefined) ?? listing?.defaultModel;

  if (!model) return undefined;

  return {
    ...choice(
      listing ?? { id, name: providerName(data, id) },
      listing?.models.find((entry) => entry.id === model) ?? {
        id: model,
        name: unlistedName(id, model)
      }
    ),
    disconnected: !listing
  };
}

/** ChatGPT's two standing choices are saved by role, so an app update can move them forward. */
export function choiceSetup({ provider, model }: ModelChoice): TierSetup {
  if (provider.id !== 1) return { provider: provider.id, model: model.id };

  const standing = [LlmModel.LUNA, LlmModel.SOL].find((role) => chatGptModelIds[role] === model.id);

  return { provider: 1, model: standing ?? model.id };
}

export interface Suggestions {
  recommendations?: readonly { tier: ModelTier; provider: 1 | string; model: string | number }[];
  suggestions?: Partial<Record<string, Partial<Record<ModelTier, TierSetup['model']>>>>;
}

function isRecommended(
  { provider, model }: ModelChoice,
  tier: ModelTier,
  { recommendations, suggestions }: Suggestions
): boolean {
  const recommended = recommendations?.find((entry) => entry.tier === tier);
  const suggestion =
    recommended?.provider === provider.id
      ? recommended.model
      : (suggestions?.[String(provider.id)]?.[tier] ??
        (provider.id === 1 ? chatGptDefault(tier) : undefined));

  return modelId(suggestion as TierSetup['model']) === model.id;
}

function matchesSearch({ provider, model, brand }: ModelChoice, search: string): boolean {
  const text = [model.name, model.id, brand.maker, provider.name].join(' ').toLocaleLowerCase();

  return search
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export interface VisibleChoice extends ModelChoice {
  recommended: boolean;
}

/** The models matching the picker's filter and search, recommended ones first. */
export function visibleChoices(
  listings: readonly ProviderModels[],
  { tier, provider, search }: { tier: ModelTier; provider?: 1 | string; search: string },
  suggested: Suggestions
): VisibleChoice[] {
  return modelChoices(listings)
    .filter(
      (entry) =>
        (provider === undefined || entry.provider.id === provider) && matchesSearch(entry, search)
    )
    .map((entry) => ({ ...entry, recommended: isRecommended(entry, tier, suggested) }))
    .sort((a, b) => Number(b.recommended) - Number(a.recommended));
}
