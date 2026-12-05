import { Injectable } from '@nestjs/common';

import { ModelPolicyService } from '#core/ai';

import { AuthService } from '../auth/auth.service.ts';
import {
  chatGptModelIds,
  LlmModel,
  LlmProvider,
  tierSetupSchema
} from './entities/llm-settings.entity.ts';
import type { LlmSettings, ModelTier, TierSetup } from './entities/llm-settings.entity.ts';
import type { ModelUpdate } from './entities/model-update.entity.ts';
import * as featureErrors from './errors.ts';
import type { ModelCatalog } from './model-selection.service.types.ts';

const defaultModels = { tiny: LlmModel.LUNA, medium: LlmModel.SOL, smart: LlmModel.SOL } as const;

/** Normalizes and resolves the configured model for each settings tier. */
@Injectable()
export class ModelSelectionService {
  constructor(
    private readonly auth: AuthService,
    private readonly policy: ModelPolicyService
  ) {}

  /** The retired family resolves to Sol; a disabled model is dropped from the selection. */
  normalize(setup: TierSetup): TierSetup {
    if (typeof setup.provider === 'string')
      return this.policy.allows(setup.model) ? setup : { provider: setup.provider };

    return setup.model === LlmModel.ASTRA ||
      !this.policy.allows(typeof setup.model === 'string' ? setup.model : undefined)
      ? { ...setup, model: LlmModel.SOL }
      : setup;
  }

  restore(values: Record<string, unknown>): LlmSettings {
    const setup = (tier: ModelTier): TierSetup => {
      const value = values[tier];
      const parsed = tierSetupSchema.safeParse(value);

      if (parsed.success) return this.normalize(parsed.data);

      return this.normalize({
        provider: LlmProvider.CHAT_GPT,
        model: Object.values(LlmModel).find((model) => model === value)
      });
    };

    return { tiny: setup('tiny'), medium: setup('medium'), smart: setup('smart') };
  }

  /** The provider and model a tier uses; ChatGPT work ignores tiers set to an API-key provider. */
  select(settings: LlmSettings, tier: ModelTier, requiredProvider?: LlmProvider) {
    const setup = settings[tier];

    if (typeof setup.provider === 'string' && requiredProvider !== LlmProvider.CHAT_GPT)
      return { provider: setup.provider, modelId: setup.model };

    const model =
      typeof setup.provider === 'string'
        ? defaultModels[tier]
        : (setup.model ?? defaultModels[tier]);

    return {
      provider: LlmProvider.CHAT_GPT,
      modelId: typeof model === 'string' ? model : chatGptModelIds[model]
    };
  }

  isCurrent(settings: LlmSettings, notice: ModelUpdate) {
    const current = this.select(settings, notice.tier);

    return current.provider === notice.provider && current.modelId === notice.previousModel;
  }

  validateChoice(setup: TierSetup, current: TierSetup, catalog: ModelCatalog): void {
    if (typeof setup.provider === 'string') this.auth.requireProvider(setup.provider);

    if (setup.model === undefined) return;

    const id = typeof setup.model === 'number' ? chatGptModelIds[setup.model] : setup.model;
    const available =
      catalog[String(setup.provider)] ??
      (setup.provider === LlmProvider.CHAT_GPT ? Object.values(chatGptModelIds) : []);
    const unchanged = current.provider === setup.provider && current.model === setup.model;

    if (!this.policy.allows(id) || (!unchanged && !available.includes(id)))
      throw featureErrors.invalidInput('Unknown provider model');
  }
}
