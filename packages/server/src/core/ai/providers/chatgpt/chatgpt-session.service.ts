import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import { StudyError } from '../../../../api/errors.ts';
import { Clock } from '../../../clock/clock.service.ts';
import { HttpFetch } from '../../../http/http-fetch.service.ts';
import { AI_CREDENTIALS } from '../../ai.tokens.ts';
import type { AiCredentials, ChatGptAccount } from '../../ai.tokens.ts';
import { readBounded } from './bounded-read.ts';
import type { ChatGptAccess } from './chatgpt-fetch.ts';
import type { Access } from './chatgpt-session.service.types.ts';

const tokensSchema = z.object({
  access_token: z.string().optional(),
  refresh_token: z.string().optional(),
  expires_in: z.number().optional()
});

/** Resolves an issuer path regardless of a trailing slash on the configured issuer. */
export const issuerUrl = (issuer: string, path: string) => `${issuer.replace(/\/$/, '')}${path}`;

/** The issuer token endpoint's HTTP status, shared by sign-in and refresh. */
export class TokenEndpointStatus {
  private constructor() {}

  /** Throws `message` with the kind the status implies unless it is a success. */
  static accept(status: number, message: string): void {
    if (status < 200 || status >= 300)
      throw new StudyError(
        [400, 401, 403].includes(status) ? 'auth' : status === 429 ? 'rate_limited' : 'transient',
        message
      );
  }
}

const sameSignIn = (a: ChatGptAccount, b: ChatGptAccount) =>
  a.subject === b.subject && a.clientId === b.clientId;

/** Owns the access token of the signed-in account: refreshes are shared, rotated refresh tokens are saved before use. */
@Injectable()
export class ChatGptSession implements ChatGptAccess {
  private account?: ChatGptAccount;
  private access?: Access;
  private pending?: Promise<string>;
  private readonly knownTokens = new Set<string>();

  constructor(
    private readonly clock: Clock,
    private readonly http: HttpFetch,
    @Inject(AI_CREDENTIALS) private readonly credentials: AiCredentials
  ) {}

  /** A stable, non-reversible key for the signed-in account, or undefined when signed out. */
  async accountKey(): Promise<string | undefined> {
    const account = await this.credentials.account();

    return account && !account.modelGrant
      ? new Bun.CryptoHasher('sha256')
          .update(JSON.stringify([account.subject, account.clientId]))
          .digest('hex')
      : undefined;
  }

  async token(signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted();
    const saved = await this.credentials.account();

    if (!saved?.refreshToken) throw new StudyError('auth', 'ChatGPT is not signed in');

    if (!saved.sharing) throw new StudyError('auth', 'ChatGPT plan is not shared');

    this.adopt(saved);

    if (this.access && this.clock.now() < this.access.renewAt) return this.access.value;

    if (!this.pending) {
      const pending = this.renew();

      this.pending = pending;
      void pending
        .finally(() => {
          if (this.pending === pending) this.pending = undefined;
        })
        .catch(() => {});
    }

    return this.pending;
  }

  refused(token: string): void {
    if (this.access?.value === token) this.access = undefined;
  }

  /** Keeps the cached token only while the saved sign-in is the one it was issued for. */
  private adopt(saved: ChatGptAccount): void {
    const current = this.account;

    if (
      current &&
      sameSignIn(current, saved) &&
      saved.refreshToken &&
      this.knownTokens.has(saved.refreshToken)
    )
      return;

    this.account = saved;
    this.access = undefined;
    this.pending = undefined;
    this.knownTokens.clear();

    if (saved.refreshToken) this.knownTokens.add(saved.refreshToken);
  }

  private async renew(): Promise<string> {
    const account = this.account;

    if (!account?.refreshToken) throw new StudyError('auth', 'ChatGPT is not signed in');

    const response = await this.http
      .fetch(issuerUrl(this.credentials.issuer, '/api/accounts/oauth/token'), {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json'
        },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: account.refreshToken,
          client_id: account.clientId
        }).toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(30_000)
      })
      .catch((cause: unknown) => {
        throw new StudyError('transient', 'ChatGPT token refresh failed', { cause });
      });

    TokenEndpointStatus.accept(response.status, 'ChatGPT token refresh failed');

    const bytes = await readBounded(response, 1024 * 1024);
    const tokens = tokensSchema.safeParse(safeJson(bytes));

    if (!tokens.success) throw new StudyError('transient', 'ChatGPT token refresh failed');

    if (this.account !== account) throw new StudyError('auth', 'ChatGPT session changed');

    if (tokens.data.refresh_token) {
      await this.credentials.saveRefresh(account, tokens.data.refresh_token);
      this.account = { ...account, refreshToken: tokens.data.refresh_token };
      this.knownTokens.add(tokens.data.refresh_token);
    }

    const value = tokens.data.access_token;

    if (!value) throw new StudyError('transient', 'Empty ChatGPT access token');

    const lifetime = Math.max(0, tokens.data.expires_in ?? 3600) * 1000;

    this.access = {
      value,
      renewAt: this.clock.now() + Math.max(lifetime - 300_000, lifetime / 2)
    };

    return value;
  }
}

function safeJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
}
