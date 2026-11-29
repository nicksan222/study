/** @file Owns models within this feature. */

import type { LlmSettings, ModelTier, TierSetup } from '@study/contracts';
import {
  chatGptModelIds,
  LlmModel,
  LlmProvider,
  StudyError,
  tierSetupSchema
} from '@study/contracts';
import { allowsAiModel, getApiKeyProvider } from '@study/server';
import { Schema } from 'effect';

import type { Preferences } from './preferences.ts';

const defaults = {
  tiny: LlmModel.LUNA,
  medium: LlmModel.SOL,
  smart: LlmModel.SOL
} as const;

export function withoutAstra(setup: TierSetup): TierSetup {
  if (typeof setup.provider === 'string')
    return allowsAiModel(setup.model) ? setup : { provider: setup.provider };

  return setup.model === LlmModel.ASTRA ||
    !allowsAiModel(typeof setup.model === 'string' ? setup.model : undefined)
    ? { ...setup, model: LlmModel.SOL }
    : setup;
}

export const resolveLlmSettings = (v: Preferences): LlmSettings => {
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

export function validateChoice(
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
