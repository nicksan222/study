import { isInferenceKeyProvider } from '@study/server/api';
import type { AvailableModel } from '@study/server/api';
import { useQueries } from '@tanstack/react-query';

import type { AiConfiguration } from '#client/lib/ai-settings.queries.ts';
import { orpc } from '#client/lib/api/index.ts';

const accountNames = {
  chatgpt: { id: 1, name: 'ChatGPT' },
  huggingface: { id: 'huggingface', name: 'Hugging Face' },
  'openrouter-signin': { id: 'openrouter-signin', name: 'OpenRouter' }
} as const;

export interface ConnectedProvider {
  id: 1 | string;
  /** A proper noun, the same in every language. */
  name: string;
}

export interface ProviderModels extends ConnectedProvider {
  models: readonly AvailableModel[];
  /** The model this account runs until the user picks another. */
  defaultModel?: string;
  loading: boolean;
  failed: boolean;
  retry: () => void;
}

export const accountName = (id: 1 | string) =>
  Object.values(accountNames).find((account) => account.id === id)?.name;

/** The account that is signed in, which runs every task no API key is chosen for. */
export function connectedAccount(data: AiConfiguration): ConnectedProvider | undefined {
  return data.status.signedIn ? accountNames[data.status.provider ?? 'chatgpt'] : undefined;
}

function connectedProviders(data: AiConfiguration): ConnectedProvider[] {
  const account = connectedAccount(data);
  const keys = data.providers.filter(
    ({ id, configured }) => configured && isInferenceKeyProvider(id)
  );

  return [...(account ? [account] : []), ...keys.map(({ id, name }) => ({ id, name }))];
}

/** One request per connected provider, so a slow or failing one never holds back the others. */
export function useAvailableModels(data: AiConfiguration | undefined): ProviderModels[] {
  const providers = data ? connectedProviders(data) : [];
  const listings = useQueries({
    queries: providers.map(({ id }) =>
      orpc.settings.availableModels.queryOptions({ input: { provider: id } })
    )
  });

  return providers.map((provider, index) => {
    const listing = listings[index];

    return {
      ...provider,
      models: listing?.data?.models ?? [],
      ...(listing?.data?.defaultModel ? { defaultModel: listing.data.defaultModel } : {}),
      loading: listing?.isPending ?? true,
      failed: listing?.isError ?? false,
      retry: () => void listing?.refetch()
    };
  });
}
