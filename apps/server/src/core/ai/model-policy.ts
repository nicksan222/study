import { StudyError } from '../../api/errors.ts';
import { chatGptModelIds, LlmModel } from '../../settings/entities/llm-settings.entity.ts';
import type { ModelTier } from '../../settings/entities/llm-settings.entity.ts';

const disabled = /(?:^|[^a-z])astra(?=[^a-z]|$)|^openrouter\/auto$/i;

/** Every identifier a model is known by must be allowed. */
export function allowsAiModel(...ids: readonly (string | undefined)[]): boolean {
  return ids.every((id) => id === undefined || !disabled.test(id));
}

export function requireAllowedAiModel(...ids: readonly (string | undefined)[]): void {
  if (!allowsAiModel(...ids)) throw new StudyError('unsupported', 'AI model is disabled');
}

export const defaultChatGptModels: Readonly<Record<ModelTier, string>> = {
  tiny: chatGptModelIds[LlmModel.LUNA],
  medium: chatGptModelIds[LlmModel.SOL],
  smart: chatGptModelIds[LlmModel.SOL]
};
