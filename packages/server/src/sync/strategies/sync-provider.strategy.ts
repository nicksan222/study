import { DiscoveryService } from '@nestjs/core';

import type { Fetch } from '#core/http';

import type { RemoteStore } from '../support/remote-store.ts';

/**
 * Registers a `SyncProvider`. The sync service discovers every provider carrying it, so adding a
 * cloud service is one decorated class in the sync module's providers.
 */
export const SyncProviderStrategy = DiscoveryService.createDecorator();

/** The provider's OAuth 2 authorization-code endpoints; every grant is PKCE for a public client. */
export interface SyncOAuth {
  readonly authorizeUrl: string;
  readonly tokenUrl: string;
  readonly scopes: readonly string[];
  /** Extra authorize parameters the provider needs, such as one asking for a refresh token. */
  readonly authorizeParams?: Readonly<Record<string, string>>;
  /**
   * The loopback port of the redirect, for a provider that only accepts redirect URIs registered
   * exactly; the app registration lists `http://127.0.0.1:<port>/auth/callback`.
   */
  readonly loopbackPort?: number;
}

/**
 * A cloud service the library syncs with. The shared code runs the sign-in, keeps and refreshes
 * the tokens and drives the sync; a provider only names its endpoints and maps the store's four
 * operations onto its API. `request` already carries the account's access token.
 */
export abstract class SyncProvider {
  /** A lowercase slug; the client keys the provider's display name on it. */
  abstract readonly id: string;
  abstract readonly oauth: SyncOAuth;
  /** A label for the connected account, such as its email address. */
  abstract account(request: Fetch): Promise<string>;
  abstract remote(request: Fetch): RemoteStore;
}
