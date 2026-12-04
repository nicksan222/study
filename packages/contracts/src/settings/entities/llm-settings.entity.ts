import { z } from 'zod';

export const LlmProvider = {
  CHAT_GPT: 1
} as const;

export type LlmProvider = (typeof LlmProvider)[keyof typeof LlmProvider];

/** ChatGPT model families. Numeric IDs are persisted in tier settings. */
export const LlmModel = {
  LUNA: 1,
  SOL: 2,
  /** Retired family still found in saved settings; it resolves to Sol. */
  ASTRA: 3
} as const;

export type LlmModel = (typeof LlmModel)[keyof typeof LlmModel];

export const chatGptModelIds = {
  [LlmModel.LUNA]: 'gpt-6-luna',
  [LlmModel.SOL]: 'gpt-6.1-sol',
  [LlmModel.ASTRA]: 'gpt-6.1-sol'
} as const;

/** Provider modules register IDs; the service checks membership before saving or requesting. */
export const apiKeyProviderIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);

export const modelIdSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^\S+$/);

export const tierSetupSchema = z.union([
  z.object({
    provider: z.literal(1),
    model: z.union([z.literal([1, 2, 3]), modelIdSchema]).optional()
  }),
  z.object({ provider: apiKeyProviderIdSchema, model: modelIdSchema.optional() })
]);

export type TierSetup = z.infer<typeof tierSetupSchema>;

export const modelTiers = ['tiny', 'medium', 'smart'] as const;

export type ModelTier = (typeof modelTiers)[number];

export const llmSettingsSchema = z.object({
  tiny: tierSetupSchema,
  medium: tierSetupSchema,
  smart: tierSetupSchema
});

export type LlmSettings = z.infer<typeof llmSettingsSchema>;

export const modelSelectionSchema = z.object({
  provider: z.union([z.literal(1), apiKeyProviderIdSchema]),
  modelId: modelIdSchema
});

/** The provider and concrete model a tier resolves to. */
export type ModelSelection = z.infer<typeof modelSelectionSchema>;
