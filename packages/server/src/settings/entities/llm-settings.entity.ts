import { z } from 'zod';

import { apiKeyProviderIdSchema } from '#auth/api';

export const LlmProvider = {
  CHAT_GPT: 1
} as const;

export type LlmProvider = (typeof LlmProvider)[keyof typeof LlmProvider];

/** ChatGPT model families. Numeric IDs are persisted in tier settings. */
export const LlmModel = {
  LUNA: 1,
  SOL: 2
} as const;

export const chatGptModelIds = {
  [LlmModel.LUNA]: 'gpt-6-luna',
  [LlmModel.SOL]: 'gpt-6.1-sol'
} as const;

export const modelIdSchema = z.string().min(1).max(200).regex(/^\S+$/);

export const tierSetupSchema = z.union([
  z.object({
    provider: z.literal(1),
    model: z.union([z.literal([LlmModel.LUNA, LlmModel.SOL]), modelIdSchema]).optional()
  }),
  z.object({ provider: apiKeyProviderIdSchema, model: modelIdSchema.optional() })
]);

export type TierSetup = z.infer<typeof tierSetupSchema>;

/** Providers whose saved API key can run any task, in the order they are offered. */
export const inferenceKeyProviders = {
  anthropic: 'Anthropic',
  google: 'Google Gemini',
  openrouter: 'OpenRouter',
  deepseek: 'DeepSeek',
  mistral: 'Mistral AI',
  groq: 'Groq',
  xai: 'xAI',
  together: 'Together AI',
  fireworks: 'Fireworks AI',
  cerebras: 'Cerebras',
  nvidia: 'NVIDIA',
  alibaba: 'Alibaba Cloud Model Studio'
} as const;

export type InferenceKeyProvider = keyof typeof inferenceKeyProviders;

export function isInferenceKeyProvider(
  provider: string | number
): provider is InferenceKeyProvider {
  return Object.hasOwn(inferenceKeyProviders, provider);
}

/** Providers a person signs in to instead of saving a key. */
export const accountProviders = {
  huggingface: 'Hugging Face',
  'openrouter-signin': 'OpenRouter'
} as const;

export type AccountProvider = keyof typeof accountProviders;

export function isAccountProvider(provider: string | number): provider is AccountProvider {
  return Object.hasOwn(accountProviders, provider);
}

export const modelTiers = ['tiny', 'medium', 'smart'] as const;

export type ModelTier = (typeof modelTiers)[number];

export const llmSettingsSchema = z.object({
  tiny: tierSetupSchema,
  medium: tierSetupSchema,
  smart: tierSetupSchema
});

export type LlmSettings = z.infer<typeof llmSettingsSchema>;

const modelSelectionSchema = z.object({
  provider: z.union([z.literal(1), apiKeyProviderIdSchema]),
  modelId: modelIdSchema
});

/** The provider and concrete model a tier resolves to. */
export type ModelSelection = z.infer<typeof modelSelectionSchema>;
