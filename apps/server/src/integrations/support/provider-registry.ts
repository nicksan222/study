/** Provider adapters normalize transfers; the server owns execution, identity and publication. */
import * as featureErrors from '../errors.ts';
import type { IntegrationProvider } from '../integration-provider.types.ts';
import { obsidianProvider } from '../providers/obsidian/support/adapter.ts';

const providers: readonly IntegrationProvider[] = [obsidianProvider];

export function integrationProvider(id: string): IntegrationProvider {
  const provider = providers.find((entry) => entry.id === id);

  if (!provider) throw featureErrors.providerUnavailable();

  return provider;
}

export function integrationProviders() {
  return providers.map((provider) => ({
    id: provider.id,
    capabilities: Object.keys(provider.capabilities) as ('import' | 'export')[]
  }));
}
