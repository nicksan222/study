import { isInferenceKeyProvider } from '@study/server/api';
import type { ModelTier } from '@study/server/api';

import { useAiConfiguration } from '#client/lib/ai-settings.queries.ts';
import type { AiConfiguration } from '#client/lib/ai-settings.queries.ts';

export function aiReadiness(data: AiConfiguration, tier: ModelTier): boolean {
  const setup = data.settings[tier];

  if (isInferenceKeyProvider(setup.provider))
    return (
      !!setup.model &&
      data.providers.some((entry) => entry.id === setup.provider && entry.configured)
    );

  return data.status.signedIn && data.status.sharing;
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

export function useAiReadiness(tier: ModelTier): AiReadiness {
  return readiness(useAiConfiguration(), (data) => aiReadiness(data, tier));
}
