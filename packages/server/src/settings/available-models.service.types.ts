import type { ListedModel } from '#core/ai';

import type { AccountProvider, InferenceKeyProvider } from './entities/llm-settings.entity.ts';

export type StrategyProvider = AccountProvider | InferenceKeyProvider;

export interface CachedListing {
  readonly key: string;
  readonly expiresAt: number;
  readonly models: Promise<readonly ListedModel[]>;
}
