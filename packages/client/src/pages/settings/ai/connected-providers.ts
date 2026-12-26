import { isInferenceKeyProvider } from '@study/server/api';

import type { AiConfiguration } from '#client/lib/ai-settings.queries.ts';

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

export const accountName = (id: 1 | string) =>
  Object.values(accountNames).find((account) => account.id === id)?.name;

/** The account that is signed in, which runs every task no API key is chosen for. */
export function connectedAccount(data: AiConfiguration): ConnectedProvider | undefined {
  return data.status.signedIn ? accountNames[data.status.provider ?? 'chatgpt'] : undefined;
}

export function connectedProviders(data: AiConfiguration): ConnectedProvider[] {
  const account = connectedAccount(data);
  const keys = data.providers.filter(
    ({ id, configured }) => configured && isInferenceKeyProvider(id)
  );

  return [...(account ? [account] : []), ...keys.map(({ id, name }) => ({ id, name }))];
}
