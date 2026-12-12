import { LlmProvider, isInferenceKeyProvider } from '@study/server/api';
import type { ModelTier } from '@study/server/api';

import { useAiConfiguration } from '#client/lib/ai-settings.queries.ts';
import type { AiConfiguration } from '#client/lib/ai-settings.queries.ts';

export type AiReadinessProvider = 'chatgpt' | 'configured-or-chatgpt';

export function aiReadiness(
  data: AiConfiguration,
  tier: ModelTier,
  provider?: AiReadinessProvider
): boolean {
  const setup = data.settings[tier];
  const signedIn = data.status.signedIn && data.status.sharing;

  if (isInferenceKeyProvider(setup.provider))
    return (
      !!setup.model &&
      data.providers.some((entry) => entry.id === setup.provider && entry.configured)
    );

  if (provider === 'chatgpt' || setup.provider === LlmProvider.CHAT_GPT) return signedIn;

  if (provider === 'configured-or-chatgpt' && signedIn) return true;

  return (
    !!setup.model &&
    data.providers.some((provider) => provider.id === setup.provider && provider.configured)
  );
}

export type AiReadiness = 'checking' | 'unavailable' | 'setup' | 'ready';

/** A pending read is checking; a failed or missing one is unavailable. */
function readiness<T>(
  query: { isPending: boolean; isError: boolean; data: T | undefined },
  ready: (data: T) => boolean
): AiReadiness {
  if (query.isPending) return 'checking';

  if (query.isError || !query.data) return 'unavailable';

  return ready(query.data) ? 'ready' : 'setup';
}

export function useAiReadiness(tier: ModelTier, provider?: AiReadinessProvider): AiReadiness {
  const query = useAiConfiguration();
  const account = readiness(query.status, (status) => status.signedIn && status.sharing);

  if (query.data && !query.isError)
    return aiReadiness(query.data, tier, provider) ? 'ready' : 'setup';

  if (provider === 'chatgpt' && account === 'ready') return account;

  if (provider === 'configured-or-chatgpt' && account === 'ready') return 'ready';

  return readiness(query, (data) => aiReadiness(data, tier, provider));
}
