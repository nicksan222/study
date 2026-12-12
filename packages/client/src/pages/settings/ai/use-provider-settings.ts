import type { ModelTier, TierSetup } from '@study/server/api';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import type { AiConfiguration } from '#client/lib/ai-settings.queries.ts';
import { orpc } from '#client/lib/api/index.ts';

/** Keep provider edits local; committed settings arrive through the live protocol. */
export function useProviderSettings(data: AiConfiguration | undefined) {
  const [selection, selectCredentialProvider] = useState<string>();
  const credentialProvider = selection ?? data?.status.provider ?? '1';
  const save = useMutation(orpc.settings.saveModelTier.mutationOptions());
  const saveKey = useMutation(orpc.auth.saveApiKey.mutationOptions());
  const [keyError, setKeyError] = useState(false);

  function setSetup(tier: ModelTier, setup: TierSetup) {
    if (data) void save.mutateAsync({ tier, setup }).catch(() => {});
  }

  return {
    credentialProvider,
    selectCredentialProvider,
    pending: save.isPending || saveKey.isPending,
    error: save.isError || keyError,
    retry: () => {
      save.reset();
      setKeyError(false);
    },
    setSetup,
    saveApiKey: async (provider: string, apiKey: string | null) => {
      try {
        await saveKey.mutateAsync({ provider, apiKey });
        setKeyError(false);
      } catch (error) {
        setKeyError(true);

        throw error;
      } finally {
        saveKey.reset();
      }
    }
  };
}
