import type { ModelTier, TierSetup } from '@study/server/api';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import type { AiConfiguration } from '#client/lib/ai-settings.queries.ts';
import { orpc } from '#client/lib/api/index.ts';

import { connectedProviders } from './connected-providers.ts';

/** Opens on what already runs the user's tasks, or on ChatGPT when nothing is connected. */
const connectedProvider = (data: AiConfiguration | undefined) =>
  String((data && connectedProviders(data)[0]?.id) ?? 1);

/** Keep provider edits local; committed settings arrive through the live protocol. */
export function useProviderSettings(data: AiConfiguration | undefined) {
  const [selection, selectCredentialProvider] = useState<string>();
  const credentialProvider = selection ?? connectedProvider(data);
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
      // Removing a key keeps its provider in view instead of falling back to another.
      selectCredentialProvider(provider);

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
