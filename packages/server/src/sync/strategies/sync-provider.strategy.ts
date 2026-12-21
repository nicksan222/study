import { DiscoveryService } from '@nestjs/core';

import type { EnvironmentVariable } from '#core/config';
import type { Fetch } from '#core/http';

import type { RemoteStore } from '../support/remote-store.ts';

/**
 * Registers a `SyncProvider`. The sync service discovers every provider carrying it, so adding a
 * cloud service is one decorated class in the sync module's providers.
 */
export const SyncProviderStrategy = DiscoveryService.createDecorator();

/**
 * The provider's OAuth 2 authorization-code endpoints; every grant is PKCE for a public client,
 * which sends a client secret only when its provider declares one.
 */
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
 * the tokens and drives the sync; a provider only names its endpoints and maps the store's
 * operations onto its API. `request` already carries the account's access token.
 *
 * Adding a provider takes four steps and touches nothing else:
 * 1. A strategy file beside this one: a `@SyncProviderStrategy()` class extending this one.
 * 2. That class in the sync module's `providers`.
 * 3. Its client id variable, and any client secret variable, in `@study/env`'s catalog, saying
 *    what to set them to.
 * 4. Those variables in the server's `release-environment.json` and the desktop bundle job of
 *    the CI workflow, so desktop releases carry the repository variables of the same names.
 */
export abstract class SyncProvider {
  /** A lowercase slug naming the provider in requests and in its saved state. */
  abstract readonly id: string;
  /** The service's own name, shown as is in every language. */
  abstract readonly name: string;
  /** The catalogued variable holding the public OAuth client id; unset, the provider is off. */
  abstract readonly clientIdVariable: EnvironmentVariable;
  /**
   * The catalogued variable holding the client secret, for a provider that issues installed apps
   * one without treating it as confidential. The provider is off until it is set too, and it is
   * sent only to the token endpoint.
   */
  readonly clientSecretVariable?: EnvironmentVariable;
  abstract readonly oauth: SyncOAuth;
  /** A label for the connected account, such as its email address. */
  abstract account(request: Fetch): Promise<string>;
  /** The account's store; `unsigned` reaches addresses the provider hands out without the token. */
  abstract remote(request: Fetch, unsigned: Fetch): RemoteStore;
}
