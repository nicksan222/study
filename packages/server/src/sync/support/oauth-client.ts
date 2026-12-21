import { z } from 'zod';

import type { OAuthGrant } from '#core/ai';
import type { Fetch } from '#core/http';

import { connectFailed, providerFailed, reconnectRequired, refreshNotGranted } from '../errors.ts';
import type { SyncOAuth } from '../strategies/sync-provider.strategy.ts';
import type { SyncTokens } from '../sync-state.repository.schema.ts';

/** Refreshes this long before the access token expires, so a request never races its expiry. */
const EXPIRY_MARGIN_MS = 60_000;

const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().positive().optional()
});

const tokenErrorSchema = z.object({ error: z.string() });

function expiresAt(now: number, expiresIn: number | undefined): number {
  // Without a lifetime the token is used until the provider answers 401.
  return expiresIn === undefined ? Number.MAX_SAFE_INTEGER : now + expiresIn * 1000;
}

async function tokenRequest(
  request: Fetch,
  oauth: SyncOAuth,
  body: Record<string, string>,
  signal?: AbortSignal
): Promise<z.infer<typeof tokenResponseSchema>> {
  const response = await request(oauth.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(body).toString(),
    signal
  });
  const text = await response.text();
  let json: unknown;

  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }

  if (response.ok) {
    const parsed = tokenResponseSchema.safeParse(json);

    if (parsed.success) return parsed.data;

    throw connectFailed(parsed.error);
  }

  // RFC 6749: a refresh token that was revoked or expired is `invalid_grant`.
  if (tokenErrorSchema.safeParse(json).data?.error === 'invalid_grant') throw reconnectRequired();

  throw providerFailed(response.status, response.headers.get('Retry-After'));
}

/** The client's credentials for a token request: the secret only when the provider issued one. */
function client(clientId: string, clientSecret: string | undefined): Record<string, string> {
  return clientSecret === undefined
    ? { client_id: clientId }
    : { client_id: clientId, client_secret: clientSecret };
}

/**
 * The provider's PKCE code grant, redeemed for tokens that can refresh. `clientSecret` is for a
 * provider that issues installed apps a secret it does not treat as confidential.
 */
export function codeGrant(
  oauth: SyncOAuth,
  clientId: string,
  clientSecret?: string
): OAuthGrant<SyncTokens> {
  return {
    loopbackPort: oauth.loopbackPort,
    authorize({ redirect, state, challenge }) {
      const url = new URL(oauth.authorizeUrl);

      url.search = new URLSearchParams({
        client_id: clientId,
        response_type: 'code',
        redirect_uri: redirect,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state,
        scope: oauth.scopes.join(' '),
        ...oauth.authorizeParams
      }).toString();

      return url.href;
    },
    async exchange({ request, code, redirect, verifier, signal, now }) {
      const tokens = await tokenRequest(
        request,
        oauth,
        {
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirect,
          code_verifier: verifier,
          ...client(clientId, clientSecret)
        },
        signal
      );

      if (!tokens.refresh_token) throw refreshNotGranted();

      return {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        expiresAt: expiresAt(now, tokens.expires_in)
      };
    }
  };
}

/** What a token session needs from its owner: the clock and where refreshed tokens go. */
export interface TokenSessionOptions {
  readonly request: Fetch;
  readonly oauth: SyncOAuth;
  readonly clientId: string;
  /** Sent with every refresh when the provider issued the app a secret. */
  readonly clientSecret?: string;
  readonly now: () => number;
  readonly save: (tokens: SyncTokens) => Promise<void>;
  readonly signal?: AbortSignal;
}

/**
 * One account's tokens: `fetch` sends each request with the access token, refreshes it shortly
 * before it expires, and refreshes once more and retries when the provider still answers 401.
 * Concurrent requests share one refresh, and every refreshed pair is saved before it is used.
 */
export class TokenSession {
  private refreshing?: Promise<SyncTokens>;

  constructor(
    private tokens: SyncTokens,
    private readonly options: TokenSessionOptions
  ) {}

  readonly fetch: Fetch = async (input, init) => {
    const send = (tokens: SyncTokens) => {
      const headers = new Headers(init?.headers);

      headers.set('Authorization', `Bearer ${tokens.accessToken}`);

      return this.unsigned(input, { ...init, headers });
    };
    const current = this.tokens;
    const response = await send(
      current.expiresAt - EXPIRY_MARGIN_MS > this.options.now()
        ? current
        : await this.refresh(current)
    );

    if (response.status !== 401) return response;

    await response.body?.cancel();
    const retried = await send(await this.refresh(this.tokens));

    if (retried.status === 401) {
      await retried.body?.cancel();

      throw reconnectRequired();
    }

    return retried;
  };

  /** Sends without the access token, cancelled together with the signed requests. */
  readonly unsigned: Fetch = (input, init) =>
    this.options.request(input, { ...init, signal: init?.signal ?? this.options.signal });

  /** Refreshes `stale` unless another request already replaced it. */
  private refresh(stale: SyncTokens): Promise<SyncTokens> {
    if (this.tokens !== stale) return Promise.resolve(this.tokens);

    this.refreshing ??= this.renew(stale).finally(() => {
      this.refreshing = undefined;
    });

    return this.refreshing;
  }

  private async renew(stale: SyncTokens): Promise<SyncTokens> {
    const { request, oauth, clientId, clientSecret, now, save, signal } = this.options;
    const granted = await tokenRequest(
      request,
      oauth,
      {
        grant_type: 'refresh_token',
        refresh_token: stale.refreshToken,
        ...client(clientId, clientSecret)
      },
      signal
    );
    const tokens = {
      accessToken: granted.access_token,
      // Providers that do not rotate refresh tokens omit it; the old one stays valid.
      refreshToken: granted.refresh_token ?? stale.refreshToken,
      expiresAt: expiresAt(now(), granted.expires_in)
    };

    await save(tokens);
    this.tokens = tokens;

    return tokens;
  }
}
