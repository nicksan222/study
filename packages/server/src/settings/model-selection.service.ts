import { Injectable } from '@nestjs/common';

import { AuthService } from '#auth';
import { ModelPolicyService } from '#core/ai';

import {
  chatGptModelIds,
  isAccountProvider,
  LlmModel,
  LlmProvider,
  tierSetupSchema
} from './entities/llm-settings.entity.ts';
import type { LlmSettings, ModelTier, TierSetup } from './entities/llm-settings.entity.ts';
import type { ModelUpdate } from './entities/model-update.entity.ts';
import * as featureErrors from './errors.ts';
import type { ModelCatalog } from './model-selection.service.types.ts';

const defaultModels = { tiny: LlmModel.LUNA, medium: LlmModel.SOL, smart: LlmModel.SOL } as const;

function modelId({ model }: TierSetup): string | undefined {
  return typeof model === 'number' ? chatGptModelIds[model] : model;
}

/** Normalizes and resolves the configured model for each settings tier. */
@Injectable()
export class ModelSelectionService {
  constructor(
    private readonly auth: AuthService,
    private readonly policy: ModelPolicyService
  ) {}

  restore(values: Record<string, unknown>): LlmSettings {
    const setup = (tier: ModelTier): TierSetup => {
      const parsed = tierSetupSchema.safeParse(values[tier]);

      if (!parsed.success) return { provider: LlmProvider.CHAT_GPT };

      const saved = parsed.data;

      if (typeof saved.model === 'string' && !this.policy.allows(saved.model))
        return { provider: saved.provider };

      return saved;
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
    if (typeof setup.provider === 'string' && !isAccountProvider(setup.provider))
      this.auth.requireProvider(setup.provider);

    if (!this.policy.allows(modelId(setup)) || !this.offers(setup, current, catalog))
      throw featureErrors.invalidInput('Unknown provider model');
  }

  /** Whether the catalog lists the choice, or it is no change at all. */
  offers(setup: TierSetup, current: TierSetup, catalog: ModelCatalog): boolean {
    const id = modelId(setup);

    if (id === undefined || (current.provider === setup.provider && current.model === setup.model))
      return true;

    const available =
      catalog[String(setup.provider)] ??
      (setup.provider === LlmProvider.CHAT_GPT ? Object.values(chatGptModelIds) : []);

    return available.includes(id);
  }
}
