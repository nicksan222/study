import { LlmProvider } from '@study/contracts';
import type { ModelTier } from '@study/contracts';

import { useAiConfiguration } from '#client/lib/study-client/ai-settings.queries.ts';
import type { AiConfiguration } from '#client/lib/study-client/ai-settings.queries.ts';

export type AiReadinessProvider = 'chatgpt' | 'configured-or-chatgpt';

export function aiReadiness(
  data: AiConfiguration,
  tier: ModelTier,
  provider?: AiReadinessProvider
): boolean {
  const setup = data.settings[tier];
  const signedIn = data.status.signedIn && data.status.sharing;

  if (provider === 'chatgpt' || setup.provider === LlmProvider.CHAT_GPT) return signedIn;

  if (provider === 'configured-or-chatgpt' && signedIn) return true;

  return (
    !!setup.model &&
    data.providers.some((provider) => provider.id === setup.provider && provider.configured)
  );
}

export type AiReadiness = 'checking' | 'unavailable' | 'setup' | 'ready';

/** A pending read is checking; a failed, stale or missing one is unavailable. */
function readiness<T>(
  query: { isPending: boolean; isError: boolean; stale: boolean; data: T | undefined },
  ready: (data: T) => boolean
): AiReadiness {
  if (query.isPending) return 'checking';

  if (query.isError || query.stale || !query.data) return 'unavailable';

  return ready(query.data) ? 'ready' : 'setup';
}

export function useAiReadiness(tier: ModelTier, provider?: AiReadinessProvider): AiReadiness {
  const query = useAiConfiguration(provider !== 'chatgpt');
  const account = readiness(query.status, (status) => status.signedIn && status.sharing);

  if (provider === 'chatgpt') return account;

  if (provider === 'configured-or-chatgpt' && account === 'ready') return 'ready';

  return readiness(query, (data) => aiReadiness(data, tier, provider));
}
