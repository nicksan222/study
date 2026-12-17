import { chatGptModelIds, LlmModel } from '#settings/api';
import type { ModelTier } from '#settings/api';

export const defaultChatGptModels: Readonly<Record<ModelTier, string>> = {
  tiny: chatGptModelIds[LlmModel.LUNA],
  medium: chatGptModelIds[LlmModel.SOL],
  smart: chatGptModelIds[LlmModel.SOL]
};
