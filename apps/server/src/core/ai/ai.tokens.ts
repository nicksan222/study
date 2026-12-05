import type { AgentRuleKey } from '../../settings/entities/agent-rules.entity.ts';
import type { Language } from '../../settings/entities/app-settings.entity.ts';
import type { ModelTier } from '../../settings/entities/llm-settings.entity.ts';

/** A signed-in ChatGPT account whose plan pays for model work. */
export interface ChatGptAccount {
  readonly subject: string;
  readonly clientId: string;
  readonly refreshToken: string | null;
  /** The user allowed Study to use their plan. */
  readonly sharing: boolean;
  readonly email?: string;
}

/** The account the sign-in owner stores and rotates refresh tokens for. */
export type Account = ChatGptAccount;

/** Supplied by the sign-in owner; the AI providers never store credentials themselves. */
export interface AiCredentials {
  /** OAuth issuer origin, such as `https://auth.openai.com`. */
  readonly issuer: string;
  account(): Promise<ChatGptAccount | null>;
  /** Persist a rotated refresh token before the access token it came with is used. */
  saveRefresh(account: ChatGptAccount, refreshToken: string): Promise<void>;
}

export const AI_CREDENTIALS = Symbol('AI_CREDENTIALS');

/** Supplied by the settings owner. */
export interface AiPreferences {
  /** The selected model id for a tier, or undefined for the built-in default. */
  modelFor(tier: ModelTier): Promise<string | undefined>;
  agentRule(key: AgentRuleKey): Promise<string>;
  language(): Promise<Language>;
}

export const AI_PREFERENCES = Symbol('AI_PREFERENCES');

export const signedOutCredentials: AiCredentials = {
  issuer: 'https://auth.openai.com',
  account: () => Promise.resolve(null),
  saveRefresh: () => Promise.resolve()
};

export const defaultPreferences: AiPreferences = {
  modelFor: () => Promise.resolve(undefined),
  agentRule: () => Promise.resolve(''),
  language: () => Promise.resolve(1)
};
