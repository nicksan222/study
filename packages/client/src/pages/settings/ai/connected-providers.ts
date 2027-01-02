import { isInferenceKeyProvider } from '@study/server/api';
import type { ModelTier } from '@study/server/api';

import { aiReadiness } from '#client/lib/ai-readiness.ts';
import type { AiConfiguration } from '#client/lib/ai-settings.queries.ts';
import { accountState, currentAccount } from '#client/lib/ai-setup.ts';

const accountNames = {
  chatgpt: { id: 1, name: 'ChatGPT' },
  huggingface: { id: 'huggingface', name: 'Hugging Face' },
  'openrouter-signin': { id: 'openrouter-signin', name: 'OpenRouter' }
} as const;

const tiers: readonly ModelTier[] = ['tiny', 'medium', 'smart'];

export interface ConnectedProvider {
  id: 1 | string;
  /** A proper noun, the same in every language. */
  name: string;
}

export const accountName = (id: 1 | string) =>
  Object.values(accountNames).find((account) => account.id === id)?.name;

/** The account that runs every task no API key is chosen for. */
export function connectedAccount(data: AiConfiguration): ConnectedProvider | undefined {
  const account = currentAccount(data);

  return accountState(data.status, account) === 'connected' ? accountNames[account] : undefined;
}

/** The account that stopped running tasks, and why. */
export function blockedAccount(
  data: AiConfiguration
): (ConnectedProvider & { state: 'plan-off' | 'expired' }) | undefined {
  const account = currentAccount(data);
  const state = accountState(data.status, account);

  return state === 'plan-off' || state === 'expired'
    ? { ...accountNames[account], state }
    : undefined;
}

/** The first task that cannot run until a model is chosen or a provider is connected. */
export const firstBlockedTask = (data: AiConfiguration) =>
  tiers.find((tier) => !aiReadiness(data, tier));

export function connectedProviders(data: AiConfiguration): ConnectedProvider[] {
  const account = connectedAccount(data);
  const keys = data.providers.filter(
    ({ id, configured }) => configured && isInferenceKeyProvider(id)
  );

  return [...(account ? [account] : []), ...keys.map(({ id, name }) => ({ id, name }))];
}
