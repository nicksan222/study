import type { ModelTier } from '@study/server/api';

import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import { openAiSettings } from '#client/lib/ai-settings-dialog.ts';
import { useRefreshAiConfiguration } from '#client/lib/ai-settings.queries.ts';
import { useAiSetupReason } from '#client/lib/ai-setup.ts';

const ready = { disabled: false, reason: undefined, popup: undefined } as const;

/**
 * How a control that sends a model request at once behaves. Without a provider it stays
 * reachable and says why it is blocked; in place of the request it opens the AI models settings,
 * or reads them again when they could not be checked.
 */
export function useModelRequest(tier: ModelTier) {
  const readiness = useAiReadiness(tier);
  const setup = useAiSetupReason(tier);
  const refresh = useRefreshAiConfiguration();
  const blocked = {
    checking: { disabled: true, reason: 'AiReadinessChecking', popup: undefined, run: () => {} },
    unavailable: {
      disabled: false,
      reason: 'AiReadinessUnavailable',
      popup: undefined,
      run: refresh
    },
    setup: { disabled: false, reason: setup, popup: 'dialog', run: openAiSettings }
  } as const;

  return {
    readiness,
    /** A request that needs no model is never blocked. */
    request: (send: () => void, needsModel = true) =>
      needsModel && readiness !== 'ready' ? blocked[readiness] : { ...ready, run: send }
  };
}
