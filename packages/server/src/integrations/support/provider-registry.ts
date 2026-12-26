/** Provider adapters normalize transfers; the server owns execution, identity and publication. */
import * as featureErrors from '../errors.ts';
import { evernoteProvider } from '../formats/evernote/support/adapter.ts';
import { googleKeepProvider } from '../formats/google-keep/support/adapter.ts';
import { notionProvider } from '../formats/notion/support/adapter.ts';
import type { IntegrationAdapter } from '../integration-provider.types.ts';
import { logseqProvider } from '../providers/logseq/support/adapter.ts';
import { markdownProvider } from '../providers/markdown/support/adapter.ts';
import { obsidianProvider } from '../providers/obsidian/support/adapter.ts';

const providers: readonly IntegrationAdapter[] = [
  notionProvider,
  obsidianProvider,
  evernoteProvider,
  googleKeepProvider,
  logseqProvider,
  markdownProvider
];

export function integrationProvider(id: string): IntegrationAdapter {
  const provider = providers.find((entry) => entry.id === id);

  if (!provider) throw featureErrors.providerUnavailable();

  return provider;
}

export function integrationProviders() {
  return providers.map((provider) => ({
    id: provider.id,
    capabilities: Object.keys(provider.capabilities) as ('import' | 'export')[],
    source: provider.capabilities.import?.source ?? null
  }));
}
