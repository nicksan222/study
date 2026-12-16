import { Injectable, Logger } from '@nestjs/common';
import type { BeforeApplicationShutdown } from '@nestjs/common';

import type { ChatGptAccount, AiCredentials } from '#core/ai';
import { ChatGptSignInService } from '#core/ai/providers/chatgpt/chatgpt-signin.service';
import { BackupParticipant } from '#core/backups/backup-participant.decorator';
import type { BackupHooks } from '#core/backups/backup-participant.decorator';
import { Clock } from '#core/clock/clock.service';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';

import { StudyError } from '../api/errors.ts';
import { AuthRepository } from './auth.repository.ts';
import type { Attempt } from './auth.service.types.ts';
import type { ApiKeyInput } from './dto/save-api-key.dto.ts';
import type { CancelSignInInput, FinishSignInInput, StartSignInInput } from './dto/sign-in.dto.ts';
import type { AiProvider } from './entities/ai-provider.entity.ts';
import type { SignInAttempt, SignInStatus } from './entities/sign-in.entity.ts';
import * as featureErrors from './errors.ts';
import { apiKeyProviders } from './support/api-key-providers.ts';

const changes = ['auth'] as const;

/** OpenAI asks for the browser step to finish within five minutes. */
const signInTimeoutMs = 300_000;

const cancelled = () => featureErrors.cancelled();

const same = (a: ChatGptAccount, b: ChatGptAccount) =>
  a.subject === b.subject &&
  a.clientId === b.clientId &&
  a.refreshToken === b.refreshToken &&
  a.sharing === b.sharing &&
  a.email === b.email;

function signInFailure(error: unknown): StudyError {
  return error instanceof StudyError
    ? error
    : featureErrors.authenticationFailed('ChatGPT sign-in failed', { cause: error });
}

/**
 * The saved ChatGPT account, provider API keys and the one sign-in attempt that may be in
 * progress. It supplies the credentials model work runs on.
 */
@Injectable()
@BackupParticipant()
export class AuthService implements AiCredentials, BackupHooks, BeforeApplicationShutdown {
  readonly issuer = 'https://auth.openai.com';
  private readonly logger = new Logger(AuthService.name);
  private active: Attempt | undefined;
  private starting: string | undefined;
  private closing = false;

  constructor(
    private readonly database: DatabaseService,
    private readonly repository: AuthRepository,
    private readonly clock: Clock,
    private readonly chatGpt: ChatGptSignInService
  ) {}

  async providers(): Promise<AiProvider[]> {
    const keys = await this.database.read((tx) => this.repository.apiKeys(tx));

    return apiKeyProviders.all.map(({ id, name }) => ({ id, name, configured: !!keys[id] }));
  }

  /** Rejects an id that names no API-key provider. */
  requireProvider(id: string): void {
    apiKeyProviders.require(id);
  }

  providerIds(): string[] {
    return apiKeyProviders.ids;
  }

  /** The provider was checked by `ApiKeyInputPipe`. */
  async saveApiKey({ provider, apiKey }: ApiKeyInput): Promise<void> {
    await this.database.transaction(changes, (tx) =>
      this.repository.saveApiKey(tx, provider, apiKey)
    );
  }

  async apiKey(provider: string): Promise<string> {
    apiKeyProviders.require(provider);
    const key = (await this.database.read((tx) => this.repository.apiKeys(tx)))[provider];

    if (!key) throw featureErrors.authenticationFailed('AI provider API key is missing');

    return key;
  }

  async status(): Promise<SignInStatus> {
    const account = await this.database.read((tx) => this.repository.account(tx));

    if (account?.modelGrant) {
      const { username, expiresAt } = account.modelGrant;

      return {
        provider: account.modelGrant.provider,
        username,
        signedIn: expiresAt === null || expiresAt > this.clock.now(),
        sharing: true,
        email: null
      };
    }

    return {
      signedIn: !!account,
      email: account?.email ?? null,
      sharing: account?.sharing ?? false
    };
  }

  /** Replaces any attempt in progress; the caller opens the returned URL in a browser. */
  async startSignIn({
    reconsent,
    callbackUrl,
    provider
  }: StartSignInInput): Promise<SignInAttempt> {
    if (this.closing) throw cancelled();

    this.cancel();

    const id = crypto.randomUUID();

    this.starting = id;
    const hostId = await this.database.transaction(changes, (tx) =>
      this.repository.ensureHostId(tx)
    );

    // A cancel, a newer start or shutdown happened while the host ID was saved.
    if (this.starting !== id) throw cancelled();

    this.starting = undefined;
    const signin = this.chatGpt.start({
      issuer: this.issuer,
      hostId,
      provider,
      callbackUrl,
      reconsent,
      now: () => this.clock.now()
    });

    this.active = { id, signin, finishing: false };

    return { url: signin.url, attemptId: id };
  }

  /** A browser callback forwarded by the client; only the pending attempt's state is accepted. */
  receiveSignInCallback(query: URLSearchParams): boolean {
    const accepted = this.active?.signin.acceptCallback(query) ?? false;

    if (!accepted) this.logger.warn('auth.callback.rejected');

    return accepted;
  }

  /** The page the browser shows once the callback has been handled. */
  signInCallbackPage(accepted: boolean): string {
    return this.chatGpt.callbackPage(accepted);
  }

  async finishSignIn(
    { attemptId }: FinishSignInInput,
    signal?: AbortSignal
  ): Promise<SignInStatus> {
    const attempt = this.active;

    if (!attempt || attempt.id !== attemptId)
      throw featureErrors.invalidInput('Unknown sign-in attempt');

    if (attempt.finishing) throw featureErrors.invalidInput('Sign-in is already finishing');

    attempt.finishing = true;

    try {
      const result = await attempt.signin
        .finish(signInTimeoutMs, signal)
        .catch((error: unknown) => {
          throw this.replaced(attempt) || signal?.aborted ? cancelled() : signInFailure(error);
        });

      if (this.replaced(attempt) || signal?.aborted) throw cancelled();

      await this.database.transaction(changes, (tx) => {
        if (this.replaced(attempt) || signal?.aborted) throw cancelled();

        return this.repository.saveAccount(tx, result.account);
      });

      return this.status();
    } finally {
      if (this.active === attempt) this.active = undefined;

      attempt.signin.dispose();
    }
  }

  /** Without an id, cancels whatever attempt is in progress. */
  cancelSignIn({ attemptId }: CancelSignInInput): boolean {
    return this.cancel(attemptId);
  }

  async signOut(): Promise<void> {
    if (this.closing) throw featureErrors.invalidInput('Auth transition in progress');

    this.cancel();
    await this.database.transaction(changes, (tx) => this.repository.deleteAccount(tx));
  }

  async account(): Promise<ChatGptAccount | null> {
    return (await this.database.read((tx) => this.repository.account(tx))) ?? null;
  }

  /**
   * Saves a refresh token rotated for `previous`. Repeating it is harmless; a sign-in that changed
   * meanwhile is never overwritten.
   */
  async saveRefresh(previous: ChatGptAccount, token: string): Promise<void> {
    await this.database.transaction(changes, async (tx) => {
      const saved = await this.repository.account(tx);
      const next = { ...previous, refreshToken: token };

      if (saved && same(saved, next)) return;

      if (!saved || !same(saved, previous))
        throw featureErrors.invalidInput('Sign-in changed during refresh');

      await this.repository.saveAccount(tx, next);
    });
  }

  async validateBackup(tx: Transaction): Promise<boolean> {
    return !(await this.repository.hasCredentials(tx));
  }

  /** Credentials stay on this device: snapshots carry neither the account nor API keys. */
  sanitizeBackup(tx: Transaction): Promise<void> {
    return this.repository.deleteCredentials(tx);
  }

  beforeApplicationShutdown(): void {
    this.closing = true;
    this.cancel();
  }

  private replaced(attempt: Attempt): boolean {
    return this.closing || this.active !== attempt;
  }

  private cancel(attemptId?: string): boolean {
    if (attemptId !== undefined && attemptId !== this.active?.id) return false;

    const attempt = this.active;

    this.starting = undefined;
    this.active = undefined;
    attempt?.signin.dispose(cancelled());

    return true;
  }
}
