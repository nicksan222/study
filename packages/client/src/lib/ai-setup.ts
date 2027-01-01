import { isInferenceKeyProvider } from '@study/server/api';
import type { ModelTier } from '@study/server/api';

import { useAiConfiguration } from '#client/lib/ai-settings.queries.ts';
import type { AiConfiguration } from '#client/lib/ai-settings.queries.ts';
import type { SignInProvider } from '#client/lib/host.ts';

export type AccountState = 'connected' | 'plan-off' | 'expired' | 'signed-out';

/**
 * An expired account still names its provider, and ChatGPT can be signed in without letting
 * Study use the plan; neither runs a task.
 */
export function accountState(
  { signedIn, sharing, provider }: AiConfiguration['status'],
  account: SignInProvider
): AccountState {
  if ((provider ?? 'chatgpt') !== account) return 'signed-out';

  if (signedIn) return sharing ? 'connected' : 'plan-off';

  return provider ? 'expired' : 'signed-out';
}

export const currentAccount = ({ status }: AiConfiguration) => status.provider ?? 'chatgpt';

const accountReasons = {
  connected: 'AiReadinessSetup',
  'signed-out': 'AiReadinessSetup',
  'plan-off': 'AiReadinessPlanOff',
  expired: 'AiReadinessExpired'
} as const satisfies Record<AccountState, string>;

/** What a tier that is not set up needs, said where its work is blocked. */
export function useAiSetupReason(tier: ModelTier) {
  const { data } = useAiConfiguration();

  if (!data) return 'AiReadinessSetup';

  const { provider, model } = data.settings[tier];

  if (!isInferenceKeyProvider(provider))
    return accountReasons[accountState(data.status, currentAccount(data))];

  const keyed = data.providers.some(({ id, configured }) => id === provider && configured);

  return keyed && !model ? 'AiReadinessModelMissing' : 'AiReadinessSetup';
}
