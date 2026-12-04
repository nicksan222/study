/** @file Owns models within this feature. */

import type { LlmSettings, ModelTier, TierSetup } from '@study/contracts';
import {
  chatGptModelIds,
  LlmModel,
  LlmProvider,
  StudyError,
  llmSettingsSchema,
  modelTiers,
  saveModelTierSchema,
  tierSetupSchema
} from '@study/contracts';
import { allowsAiModel, atomic, getApiKeyProvider, validatedMutation } from '@study/server';
import type { Transaction } from '@study/server';
import { Schema } from 'effect';

import type { CatalogSnapshot } from '#server/features/settings/store/catalog';
import { SettingsStore } from '#server/features/settings/store/index';
import type { Preferences } from '#server/features/settings/store/preferences';

const defaults = {
  tiny: LlmModel.LUNA,
  medium: LlmModel.SOL,
  smart: LlmModel.SOL
} as const;

function withoutAstra(setup: TierSetup): TierSetup {
  if (typeof setup.provider === 'string')
    return allowsAiModel(setup.model) ? setup : { provider: setup.provider };

  return setup.model === LlmModel.ASTRA ||
    !allowsAiModel(typeof setup.model === 'string' ? setup.model : undefined)
    ? { ...setup, model: LlmModel.SOL }
    : setup;
}

const llmSettings = (v: Preferences): LlmSettings => {
  const setup = (key: string): LlmSettings['tiny'] => {
    const saved = v[key];

    if (Schema.is(tierSetupSchema)(saved)) return withoutAstra(saved);

    return withoutAstra({
      provider: LlmProvider.CHAT_GPT,
      model:
        typeof saved === 'number' && Object.values(LlmModel).some((model) => model === saved)
          ? (saved as LlmModel)
          : undefined
    });
  };

  return { tiny: setup('tiny'), medium: setup('medium'), smart: setup('smart') };
};

/** The catalog snapshot without ChatGPT entries recorded for a different account. */
export function accountCatalog(
  state: CatalogSnapshot,
  account: string | null | undefined
): CatalogSnapshot {
  if (state.chatAccount === account) return state;

  const { '1': _chat, ...catalog } = state.catalog;

  return {
    ...state,
    catalog,
    recommendations: state.recommendations.filter((notice) => notice.provider !== 1),
    dismissed: state.dismissed.filter((notice) => notice.provider !== 1)
  };
}

/** The saved model selection inside a caller-owned transaction. */
export const savedLlmSettings = (tx: Transaction) =>
  llmSettings(tx.store(SettingsStore).preference('llm'));

/** The stored catalog snapshot as the given ChatGPT account may see it. */
export const visibleCatalog = (tx: Transaction, account: string | null | undefined) =>
  accountCatalog(tx.store(SettingsStore).catalogSnapshot(), account);

export function selectedModel(
  settings: LlmSettings,
  tier: ModelTier,
  requiredProvider?: LlmProvider
) {
  const setup = settings[tier];

  if (typeof setup.provider === 'string' && requiredProvider !== LlmProvider.CHAT_GPT) {
    return { provider: setup.provider, modelId: setup.model };
  }

  const model =
    typeof setup.provider === 'string' ? defaults[tier] : (setup.model ?? defaults[tier]);

  return {
    provider: LlmProvider.CHAT_GPT,
    modelId: typeof model === 'string' ? model : chatGptModelIds[model]
  };
}

function validateChoice(
  setup: TierSetup,
  saved: TierSetup,
  catalog: Readonly<Record<string, readonly string[]>>
) {
  if (typeof setup.provider === 'string') getApiKeyProvider(setup.provider);

  if (setup.model === undefined) return;

  const id = typeof setup.model === 'number' ? chatGptModelIds[setup.model] : setup.model;
  const available =
    catalog[String(setup.provider)] ??
    (setup.provider === LlmProvider.CHAT_GPT ? Object.values(chatGptModelIds) : []);
  const unchanged = saved.provider === setup.provider && saved.model === setup.model;

  if (!allowsAiModel(id) || (!unchanged && !available.includes(id)))
    throw new StudyError('invalid_input', 'Unknown provider model');
}

export function settingsModelOperations(account: () => string | null | undefined) {
  return {
    llmSettings: atomic(savedLlmSettings),
    saveLlmSettings: validatedMutation({
      input: llmSettingsSchema,
      message: 'Invalid settings',
      write: (tx, input) => {
        const catalog = visibleCatalog(tx, account()).catalog;
        const saved = savedLlmSettings(tx);

        for (const tier of modelTiers) validateChoice(input[tier], saved[tier], catalog);

        tx.store(SettingsStore).replacePreferences('llm', {
          tiny: withoutAstra(input.tiny),
          medium: withoutAstra(input.medium),
          smart: withoutAstra(input.smart)
        });

        return {};
      }
    }),
    saveModelTier: validatedMutation({
      input: saveModelTierSchema,
      message: 'Invalid model selection',
      write: (tx, { tier, setup }) => {
        const saved = savedLlmSettings(tx);

        validateChoice(setup, saved[tier], visibleCatalog(tx, account()).catalog);
        tx.store(SettingsStore).replacePreferences('llm', {
          ...saved,
          [tier]: withoutAstra(setup)
        });

        return {};
      }
    }),
    model: atomic((tx, tier: ModelTier, requiredProvider?: LlmProvider) => {
      try {
        const selection = selectedModel(savedLlmSettings(tx), tier, requiredProvider);

        if (typeof selection.provider === 'string') getApiKeyProvider(selection.provider);

        if (!selection.modelId) throw new StudyError('config', 'Select a model in settings');

        return { ...selection, modelId: selection.modelId };
      } catch (error) {
        throw error instanceof StudyError && error.kind !== 'invalid_input'
          ? error
          : new StudyError('config', 'Invalid configured model', { cause: error });
      }
    })
  };
}
