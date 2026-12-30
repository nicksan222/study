import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type {
  BeforeApplicationShutdown,
  OnApplicationBootstrap,
  OnModuleInit
} from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';

import { StudyError } from '#api/errors';
import { ChatGptSignInService } from '#core/ai';
import { BackupsService } from '#core/backups';
import { Clock } from '#core/clock';
import { STUDY_ENVIRONMENT, STUDY_OPTIONS } from '#core/config';
import type { StudyEnvironment, StudyOptions } from '#core/config';
import { HttpFetch } from '#core/http';

import type {
  BeginConnectInput,
  CancelConnectInput,
  CompleteConnectInput,
  SyncNowInput,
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
 * endpoints and store. Syncs run one at a time, and a conflict is recorded, never overwritten
 * unless the user settles it for one side. A pulled copy is agreed on only once a start has
 * applied it.
 */
@Injectable()
export class SyncService
  implements OnModuleInit, OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(SyncService.name);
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
    private readonly backups: BackupsService,
    @Inject(STUDY_OPTIONS) private readonly options: StudyOptions,
    @Optional()
    @Inject(STUDY_ENVIRONMENT)
    private readonly environment: StudyEnvironment = {}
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

  /** Settles the pulls a start has just applied or dropped; a host that cannot apply has none. */
  async onApplicationBootstrap(): Promise<void> {
    if (!this.engine.capabilities.apply) return;

    for (const id of this.providers.keys()) await this.serialized(() => this.settle(id));
  }

  async status(): Promise<SyncStatus> {
    const providers: SyncProviderStatus[] = [];

    for (const [id, provider] of [...this.providers].sort(([a], [b]) => a.localeCompare(b))) {
      const state = await this.state.read(id);

      providers.push({
        id,
        name: provider.name,
        configured: this.configuredClientId(provider) !== undefined,
        connected: state !== undefined,
        account: state?.account ?? null,
        lastSyncedAt: state?.lastSyncedAt ?? null,
        conflict: state?.conflict ?? false,
        reconnectRequired: state?.reconnect ?? false
      });
    }

    return {
      restartRequired: await this.engine.restartPending(),
      capabilities: this.engine.capabilities,
      providers
    };
  }

  /** Starts the provider's authorization; the browser completes it at the returned URL. */
  beginConnect({ provider }: BeginConnectInput): SyncConnectAttempt {
    if (this.closing) throw featureErrors.connectCancelled();

    if (!this.engine.capabilities.connect) throw featureErrors.syncUnavailable();

    const strategy = this.provider(provider);
    const clientId = this.clientId(provider);

    this.cancel();

    const signin = this.signIns.authorize(
      codeGrant(strategy.oauth, clientId, this.clientSecret(strategy))
    );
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
          ...(same ? previous : { conflict: false }),
          account,
          tokens: current,
          reconnect: undefined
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

  /**
   * Pushes, pulls or does nothing; a pull applies at the next start. `resolve` settles a conflict
   * for one side, replacing the other.
   */
  syncNow({ provider, resolve }: SyncNowInput, signal?: AbortSignal): Promise<SyncOutcome> {
    const strategy = this.provider(provider);

    return this.serialized(async () => {
      const state = await this.state.read(provider);

      if (!state) throw featureErrors.notConnected();

      let saved: SyncState = state;
      const save = async (next: SyncState) => {
        saved = next;
        await this.state.write(provider, saved);
      };
      const session = this.session(provider, state.tokens, signal, (tokens) =>
        save({ ...saved, tokens })
      );

      try {
        const result = await this.engine.sync(
          strategy.remote(session.fetch, session.unsigned),
          {
            last: state.lastManifest,
            local: state.lastLocal,
            pending: state.pendingPush,
            version: state.lastVersion
          },
          { resolve, intend: (manifest) => save({ ...saved, pendingPush: manifest }) }
        );
        const now = this.clock.now();

        await save(
          result.restore === undefined
            ? {
                ...saved,
                lastManifest: result.manifest,
                lastLocal: result.local === result.manifest ? undefined : result.local,
                lastVersion: result.version,
                lastSyncedAt: now,
                conflict: false,
                pendingPush: undefined
              }
            : {
                ...saved,
                pendingPull: {
                  manifest: result.manifest,
                  restore: result.restore,
                  forced: resolve === 'pull',
                  at: now,
                  version: result.version
                },
                pendingPush: undefined
              }
        );

        return { outcome: outcomes[result.action] };
      } catch (error) {
        if (!(error instanceof StudyError)) throw error;

        if (error.reason === 'sync.reconnect_required') await save({ ...saved, reconnect: true });

        if (error.reason !== 'sync.conflict') throw error;

        await save({ ...saved, conflict: true });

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

  /**
   * Promotes a pulled copy the last start applied to the manifest both sides agree on, or drops
   * one it abandoned, so a sync after it compares against what the library really holds.
   */
  private async settle(id: string): Promise<void> {
    const state = await this.state.read(id);
    const pulled = state?.pendingPull;

    if (!state || !pulled) return;

    const restore = await this.engine.restoreState(pulled.restore);

    if (restore === 'pending') return;

    if (restore === 'abandoned') {
      await this.state.write(id, { ...state, pendingPull: undefined });

      return;
    }

    // Measured after the start's own writes, which the providers' modules finish first.
    const local = await this.engine.imageHash();

    await this.state.write(id, {
      ...state,
      pendingPull: undefined,
      lastManifest: pulled.manifest,
      lastLocal: local === pulled.manifest ? undefined : local,
      lastVersion: pulled.version,
      lastSyncedAt: pulled.at,
      conflict: false
    });

    // An ordinary pull replaced a library that held nothing unsynced but its shorts, which never
    // leave a device and can be made again, so its recovery copy only blocks the next pull; a forced pull's copy waits for the user to discard it. A copy
    // that cannot be discarded now stays, and the next pull names it.
    if (!pulled.forced)
      await this.backups.discardRecovery().catch((error: unknown) => {
        this.logger.warn(`The recovery copy of a pulled library was kept: ${String(error)}`);
      });
  }

  /** The provider's client id, once its sign-in has all it needs: a secret too if it declares one. */
  private configuredClientId(provider: SyncProvider): string | undefined {
    if (provider.clientSecretVariable !== undefined && this.clientSecret(provider) === undefined)
      return undefined;

    return this.options.syncClients[provider.id] ?? this.environment[provider.clientIdVariable];
  }

  /** The provider's optional client secret: the options win over its catalogued variable. */
  private clientSecret(provider: SyncProvider): string | undefined {
    const variable = provider.clientSecretVariable;

    return (
      this.options.syncClientSecrets[provider.id] ??
      (variable === undefined ? undefined : this.environment[variable])
    );
  }

  private clientId(id: string): string {
    const clientId = this.configuredClientId(this.provider(id));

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
      clientSecret: this.clientSecret(this.provider(provider)),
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
