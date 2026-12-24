import type {
  AccountProvider,
  AgentRuleKey,
  InferenceKeyProvider,
  Language,
  ModelTier
} from '#settings/api';

/** A signed-in ChatGPT account whose plan pays for model work. */
export interface ChatGptAccount {
  readonly modelGrant?: {
    readonly provider: AccountProvider;
    readonly accessToken: string;
    readonly expiresAt: number | null;
    readonly username?: string;
  };
  readonly subject: string;
  readonly clientId: string;
  readonly refreshToken: string | null;
  /** The user allowed Study to use their plan. */
  readonly sharing: boolean;
  readonly email?: string;
}

/** Whether the account holds a model grant that has not expired. */
export function hasUsableModelGrant(account: ChatGptAccount | null): boolean {
  const grant = account?.modelGrant;

  return grant !== undefined && (grant.expiresAt === null || grant.expiresAt > Date.now());
}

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
  selectedKey(
    tier: ModelTier
  ): Promise<{ provider: InferenceKeyProvider; model: string; key: string } | undefined>;
  modelFor(tier: ModelTier): Promise<string | undefined>;
  /** The model chosen for a tier on a signed-in provider, or undefined for that provider's own. */
  accountModel(tier: ModelTier, provider: AccountProvider): Promise<string | undefined>;
  agentRule(key: AgentRuleKey): Promise<string>;
  language(): Promise<Language>;
}

export const AI_PREFERENCES = Symbol('AI_PREFERENCES');
