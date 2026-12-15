import { chatGptModelIds, LlmModel } from '../../settings/entities/llm-settings.entity.ts';
import type { ModelTier } from '../../settings/entities/llm-settings.entity.ts';

export const defaultChatGptModels: Readonly<Record<ModelTier, string>> = {
  tiny: chatGptModelIds[LlmModel.LUNA],
  medium: chatGptModelIds[LlmModel.SOL],
  smart: chatGptModelIds[LlmModel.SOL]
};
