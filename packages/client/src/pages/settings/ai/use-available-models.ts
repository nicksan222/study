import type { AvailableModel } from '@study/server/api';
import { useQueries } from '@tanstack/react-query';

import type { AiConfiguration } from '#client/lib/ai-settings.queries.ts';
import { orpc } from '#client/lib/api/index.ts';

import { connectedProviders } from './connected-providers.ts';
import type { ConnectedProvider } from './connected-providers.ts';

export interface ProviderModels extends ConnectedProvider {
  models: readonly AvailableModel[];
  /** The model this account runs until the user picks another. */
  defaultModel?: string;
  loading: boolean;
  failed: boolean;
  retry: () => void;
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
