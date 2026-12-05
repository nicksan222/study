import { Injectable, Logger } from '@nestjs/common';
import type { BeforeApplicationShutdown } from '@nestjs/common';
import { StudyError } from '@study/contracts';
import type {
  AiProvider,
  ApiKeyInput,
  CancelSignInInput,
  FinishSignInInput,
  SignInAttempt,
  SignInStatus,
  StartSignInInput
} from '@study/contracts';

import { signedOutCredentials } from '../core/ai/ai.tokens.ts';
import type { Account, AiCredentials } from '../core/ai/ai.tokens.ts';
import { ChatGptSignInService } from '../core/ai/providers/chatgpt/chatgpt-signin.service.ts';
import type { ChatGptSignIn } from '../core/ai/providers/chatgpt/chatgpt-signin.service.ts';
import { BackupParticipant } from '../core/backups/backup-participant.decorator.ts';
import type { BackupHooks } from '../core/backups/backup-participant.decorator.ts';
import { Clock } from '../core/clock/clock.service.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { AuthRepository } from './auth.repository.ts';
import * as featureErrors from './errors.ts';

export interface PublicAccount {
  readonly subject: string;
  readonly email?: string;
  readonly sharing: boolean;
}

interface Attempt {
  readonly id: string;
  readonly signin: ChatGptSignIn;
  finishing: boolean;
}

const changes = ['auth'] as const;

/** OpenAI asks for the browser step to finish within five minutes. */
const signInTimeoutMs = 300_000;

const cancelled = () => featureErrors.cancelled();

const same = (a: Account, b: Account) =>
  a.subject === b.subject &&
  a.clientId === b.clientId &&
  a.refreshToken === b.refreshToken &&
  a.sharing === b.sharing &&
  a.email === b.email;

/** Providers a user may store an API key for; keys stay in the private credential scope. */
const aiProviders = [
  { id: 'anthropic', name: 'Anthropic' },
  { id: 'google', name: 'Google Gemini' },
  { id: 'openrouter', name: 'OpenRouter' },
  { id: 'deepseek', name: 'DeepSeek' },
  { id: 'mistral', name: 'Mistral AI' },
  { id: 'groq', name: 'Groq' },
  { id: 'xai', name: 'xAI' },
  { id: 'together', name: 'Together AI' },
  { id: 'fireworks', name: 'Fireworks AI' },
  { id: 'cerebras', name: 'Cerebras' }
] as const satisfies readonly { readonly id: string; readonly name: string }[];

function requireAiProvider(id: string): void {
  if (!aiProviders.some((provider) => provider.id === id))
    throw featureErrors.invalidInput('Unknown AI provider');
}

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
  readonly issuer = signedOutCredentials.issuer;
  private readonly logger = new Logger(AuthService.name);
  private active: Attempt | undefined;
  private closing = false;

  constructor(
    private readonly database: DatabaseService,
    private readonly repository: AuthRepository,
    private readonly clock: Clock,
    private readonly chatGpt: ChatGptSignInService
  ) {}

  providers(): AiProvider[] {
    const keys = this.database.read((tx) => this.repository.apiKeys(tx));

    return aiProviders.map(({ id, name }) => ({ id, name, configured: !!keys[id] }));
  }

  /** Rejects an id that names no API-key provider. */
  requireProvider(id: string): void {
    requireAiProvider(id);
  }

  providerIds(): string[] {
    return aiProviders.map(({ id }) => id);
  }

  saveApiKey({ provider, apiKey }: ApiKeyInput): void {
    requireAiProvider(provider);
    this.database.transaction(changes, (tx) => this.repository.saveApiKey(tx, provider, apiKey));
  }

  apiKey(provider: string): string {
    requireAiProvider(provider);
    const key = this.database.read((tx) => this.repository.apiKeys(tx))[provider];

    if (!key) throw featureErrors.authenticationFailed('AI provider API key is missing');

    return key;
  }

  status(): SignInStatus {
    const account = this.database.read((tx) => this.repository.account(tx));

    return {
      signedIn: !!account,
      email: account?.email ?? null,
      sharing: account?.sharing ?? false
    };
  }

  /** Replaces any attempt in progress; the caller opens the returned URL in a browser. */
  startSignIn({ reconsent, callbackUrl }: StartSignInInput): SignInAttempt {
    if (this.closing) throw cancelled();

    this.cancel();

    const hostId = this.database.transaction(changes, (tx) => this.repository.ensureHostId(tx));
    const signin = this.chatGpt.start({
      issuer: this.issuer,
      hostId,
      callbackUrl,
      reconsent,
      now: () => this.clock.now()
    });
    const id = crypto.randomUUID();

    this.active = { id, signin, finishing: false };

    return { url: signin.url, attemptId: id };
  }

  /** A browser callback forwarded by the client; only the pending attempt's state is accepted. */
  receiveSignInCallback(query: URLSearchParams): boolean {
    let accepted = false;

    try {
      accepted = this.active?.signin.acceptCallback(query) ?? false;
    } catch {
      // The authorization payload is never logged.
    }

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

      this.database.transaction(changes, (tx) => this.repository.saveAccount(tx, result.account));

      return {
        signedIn: true,
        email: result.account.email ?? null,
        sharing: result.account.sharing
      };
    } finally {
      if (this.active === attempt) this.active = undefined;

      attempt.signin.dispose();
    }
  }

  /** Without an id, cancels whatever attempt is in progress. */
  cancelSignIn({ attemptId }: CancelSignInInput): boolean {
    return this.cancel(attemptId);
  }

  signOut(): void {
    if (this.closing) throw featureErrors.invalidInput('Auth transition in progress');

    this.cancel();
    this.database.transaction(changes, (tx) => this.repository.deleteAccount(tx));
  }

  /** Changes with every credential change; derived model clients compare it. */
  credentialGeneration(): string {
    return this.database.read((tx) => this.repository.credentialGeneration(tx));
  }

  publicAccount(): PublicAccount | undefined {
    const account = this.database.read((tx) => this.repository.account(tx));

    return account
      ? { subject: account.subject, email: account.email, sharing: account.sharing }
      : undefined;
  }

  account(): Promise<Account | null> {
    return Promise.resolve(this.database.read((tx) => this.repository.account(tx)) ?? null);
  }

  saveRefresh(previous: Account, token: string): Promise<void> {
    this.rotateRefreshToken({ previous, token });

    return Promise.resolve();
  }

  /**
   * Saves a refresh token rotated for `previous`. Repeating it is harmless; a sign-in that changed
   * meanwhile is never overwritten.
   */
  rotateRefreshToken({ previous, token }: { readonly previous: Account; readonly token: string }) {
    this.database.transaction(changes, (tx) => {
      const saved = this.repository.account(tx);
      const next = { ...previous, refreshToken: token };

      if (saved && same(saved, next)) return;

      if (!saved || !same(saved, previous))
        throw featureErrors.invalidInput('Sign-in changed during refresh');

      this.repository.saveAccount(tx, next);
    });
  }

  validateBackup(tx: Transaction): boolean {
    return !this.repository.hasCredentials(tx);
  }

  /** Credentials stay on this device: snapshots carry neither the account nor API keys. */
  sanitizeBackup(tx: Transaction): void {
    this.repository.deleteCredentials(tx);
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

    this.active = undefined;
    attempt?.signin.dispose(cancelled());

    return true;
  }
}
