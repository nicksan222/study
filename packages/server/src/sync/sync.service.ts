import { Inject, Injectable } from '@nestjs/common';
import type { BeforeApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';

import { StudyError } from '#api/errors';
import { ChatGptSignInService } from '#core/ai';
import { Clock } from '#core/clock';
import { STUDY_OPTIONS } from '#core/config';
import type { StudyOptions } from '#core/config';
import { HttpFetch } from '#core/http';

import type {
  BeginConnectInput,
  CancelConnectInput,
  CompleteConnectInput,
  SyncProviderInput
} from './dto/sync.dto.ts';
import { SyncValidation } from './dto/sync.validation.ts';
import type {
  SyncConnectAttempt,
  SyncOutcome,
  SyncProviderStatus,
  SyncStatus
} from './entities/sync-status.entity.ts';
import * as featureErrors from './errors.ts';
import { SyncProvider, SyncProviderStrategy } from './strategies/sync-provider.strategy.ts';
import { codeGrant, TokenSession } from './support/oauth-client.ts';
import { SyncEngine } from './sync-engine.service.ts';
import type { SyncState } from './sync-state.repository.schema.ts';
import { SyncStateStore } from './sync-state.repository.ts';
import type { ConnectAttempt } from './sync.service.types.ts';

const connectTimeoutMs = 300_000;

const outcomes = { push: 'pushed', pull: 'pulled', nothing: 'nothing' } as const;

/**
 * Connects the registered sync providers and syncs the library with them. Every provider runs
 * the same PKCE sign-in, token refresh and state handling here; a provider only describes its
 * endpoints and store. Syncs run one at a time, and a conflict is recorded, never overwritten.
 */
@Injectable()
export class SyncService implements OnModuleInit, BeforeApplicationShutdown {
  private readonly providers = new Map<string, SyncProvider>();
  private active?: ConnectAttempt;
  private closing = false;
  private running: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly engine: SyncEngine,
    private readonly state: SyncStateStore,
    private readonly signIns: ChatGptSignInService,
    private readonly http: HttpFetch,
    private readonly clock: Clock,
    @Inject(STUDY_OPTIONS) private readonly options: StudyOptions
  ) {}

  onModuleInit(): void {
    for (const { instance } of this.discovery.getProviders({
      metadataKey: SyncProviderStrategy.KEY
    })) {
      if (!(instance instanceof SyncProvider)) throw featureErrors.invalidProvider();

      const provider: SyncProvider = instance;

      if (!SyncValidation.providerId(provider.id) || this.providers.has(provider.id))
        throw featureErrors.invalidProvider();

      this.providers.set(provider.id, provider);
    }
  }

  async status(): Promise<SyncStatus> {
    const providers: SyncProviderStatus[] = [];

    for (const id of [...this.providers.keys()].sort()) {
      const state = await this.state.read(id);

      providers.push({
        id,
        configured: this.options.syncClients[id] !== undefined,
        connected: state !== undefined,
        account: state?.account ?? null,
        lastSyncedAt: state?.lastSyncedAt ?? null,
        conflict: state?.conflict ?? false
      });
    }

    return { restartRequired: await this.engine.restartPending(), providers };
  }

  /** Starts the provider's authorization; the browser completes it at the returned URL. */
  beginConnect({ provider, callbackUrl }: BeginConnectInput): SyncConnectAttempt {
    if (this.closing) throw featureErrors.connectCancelled();

    const strategy = this.provider(provider);
    const clientId = this.clientId(provider);

    this.cancel();

    const signin = this.signIns.authorize(codeGrant(strategy.oauth, clientId), callbackUrl);
    const id = crypto.randomUUID();

    this.active = { id, provider, signin, finishing: false };

    return { url: signin.url, attemptId: id };
  }

  /** Waits for the browser's redirect, redeems it and saves the connection beside the library. */
  async completeConnect(
    { attemptId }: CompleteConnectInput,
    signal?: AbortSignal
  ): Promise<SyncStatus> {
    const attempt = this.active;

    if (!attempt || attempt.id !== attemptId) throw featureErrors.unknownConnectAttempt();

    if (attempt.finishing) throw featureErrors.unknownConnectAttempt();

    attempt.finishing = true;

    try {
      const tokens = await attempt.signin
        .finish(connectTimeoutMs, signal)
        .catch((error: unknown) => {
          if (this.replaced(attempt) || signal?.aborted) throw featureErrors.connectCancelled();

          throw error instanceof StudyError ? error : featureErrors.connectFailed(error);
        });
      const previous = await this.state.read(attempt.provider);
      let current = tokens;
      const session = this.session(attempt.provider, tokens, signal, async (refreshed) => {
        current = refreshed;
      });
      const strategy: SyncProvider = this.provider(attempt.provider);
      const account = await strategy.account(session.fetch);

      if (this.replaced(attempt) || signal?.aborted) throw featureErrors.connectCancelled();

      // Reconnecting the same account keeps its sync position; another account starts afresh.
      const same = previous?.account === account;

      await this.serialized(() =>
        this.state.write(attempt.provider, {
          account,
          tokens: current,
          lastManifest: same ? previous.lastManifest : undefined,
          lastSyncedAt: same ? previous.lastSyncedAt : undefined,
          conflict: same ? previous.conflict : false
        })
      );

      return await this.status();
    } finally {
      if (this.active === attempt) this.active = undefined;

      attempt.signin.dispose();
    }
  }

  /** Without an id, cancels whatever authorization is in progress. */
  cancelConnect({ attemptId }: CancelConnectInput): boolean {
    return this.cancel(attemptId);
  }

  /** Forgets the account on this device; the remote copy stays where it is. */
  async disconnect({ provider }: SyncProviderInput): Promise<SyncStatus> {
    this.provider(provider);

    if (this.active?.provider === provider) this.cancel();

    await this.serialized(() => this.state.remove(provider));

    return this.status();
  }

  /** Pushes, pulls or does nothing; a pull applies at the next start. */
  syncNow({ provider }: SyncProviderInput, signal?: AbortSignal): Promise<SyncOutcome> {
    const strategy = this.provider(provider);

    return this.serialized(async () => {
      const state = await this.state.read(provider);

      if (!state) throw featureErrors.notConnected();

      let saved: SyncState = state;
      const session = this.session(provider, state.tokens, signal, async (tokens) => {
        saved = { ...saved, tokens };
        await this.state.write(provider, saved);
      });

      try {
        const { action, manifest } = await this.engine.sync(
          strategy.remote(session.fetch),
          state.lastManifest
        );

        if (action === 'conflict') throw featureErrors.syncConflict();

        await this.state.write(provider, {
          ...saved,
          lastManifest: manifest,
          lastSyncedAt: this.clock.now(),
          conflict: false
        });

        return { outcome: outcomes[action] };
      } catch (error) {
        if (!(error instanceof StudyError && error.reason === 'sync.conflict')) throw error;

        await this.state.write(provider, { ...saved, conflict: true });

        return { outcome: 'conflict' };
      }
    });
  }

  beforeApplicationShutdown(): void {
    this.closing = true;
    this.cancel();
  }

  private provider(id: string): SyncProvider {
    const provider = this.providers.get(id);

    if (!provider) throw featureErrors.unknownProvider();

    return provider;
  }

  private clientId(id: string): string {
    const clientId = this.options.syncClients[id];

    if (clientId === undefined) throw featureErrors.providerNotConfigured();

    return clientId;
  }

  private session(
    provider: string,
    tokens: SyncState['tokens'],
    signal: AbortSignal | undefined,
    save: (tokens: SyncState['tokens']) => Promise<void>
  ): TokenSession {
    return new TokenSession(tokens, {
      request: this.http.fetch,
      oauth: this.provider(provider).oauth,
      clientId: this.clientId(provider),
      now: () => this.clock.now(),
      save,
      signal
    });
  }

  /** Runs `work` after every earlier sync or disconnect has settled. */
  private serialized<T>(work: () => Promise<T>): Promise<T> {
    const next = this.running.then(work, work);

    this.running = next.catch(() => undefined);

    return next;
  }

  private replaced(attempt: ConnectAttempt): boolean {
    return this.closing || this.active !== attempt;
  }

  private cancel(attemptId?: string): boolean {
    if (attemptId !== undefined && attemptId !== this.active?.id) return false;

    const attempt = this.active;

    this.active = undefined;
    attempt?.signin.dispose(featureErrors.connectCancelled());

    return attempt !== undefined;
  }
}
