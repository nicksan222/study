import { inferenceKeyProviders } from '#settings/api';

import * as featureErrors from '../errors.ts';

type ApiKeyProvider = { readonly id: string; readonly name: string };

/** Providers a user may store an API key for; keys stay in the private credential scope. */
class ApiKeyProviders {
  constructor(readonly all: readonly ApiKeyProvider[]) {}

  get ids(): string[] {
    return this.all.map(({ id }) => id);
  }

  /** Rejects an id that names no API-key provider. */
  require(id: string): void {
    if (!this.all.some((provider) => provider.id === id))
      throw featureErrors.invalidInput('Unknown AI provider');
  }
}

export const apiKeyProviders = new ApiKeyProviders(
  Object.entries(inferenceKeyProviders).map(([id, name]) => ({ id, name }))
);
