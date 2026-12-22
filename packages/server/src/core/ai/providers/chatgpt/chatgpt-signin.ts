import { text } from '@study/localization';
import { z } from 'zod';

import { StudyError } from '#api/errors';
import { loopbackCallbackUrlSchema } from '#auth/api';
import { sha256 } from '#core/crypto';

import type { ChatGptAccount } from '../../ai.tokens.ts';
import type { GrantExchange, OAuthGrant } from '../model-provider.types.ts';
import { modelProviders } from '../model-providers.ts';
import { readBounded } from './bounded-read.ts';
import { issuerUrl, TokenEndpointStatus } from './chatgpt-session.service.ts';
import type {
  SignInCallbackListener,
  SignInCallbackListening
} from './signin-callback-listener.ts';

const claimsSchema = z.object({
  iss: z.string(),
  aud: z.union([z.string(), z.array(z.string())]),
  sub: z.string(),
  nonce: z.string(),
  exp: z.number(),
  email: z.string().optional()
});

const tokenSchema = z.object({
  id_token: z.string().optional(),
  access_token: z.string().optional(),
  refresh_token: z.string().optional(),
  expires_in: z.number().optional(),
  scope: z.string().optional()
});

type Claims = z.output<typeof claimsSchema>;

type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const random = () =>
  crypto.getRandomValues(new Uint8Array(32)).toBase64({ alphabet: 'base64url', omitPadding: true });

const resource = 'https://api.openai.com/v1';

const dynamicClient = 'dynamic_agent_client';

export interface ChatGptSignInOptions {
  readonly issuer: string;
  readonly provider?: 'chatgpt' | keyof typeof modelProviders;
  readonly hostId: string;
  readonly clientId?: string;
  /** A page of the client that forwards the callback; without it `listener` receives it. */
  readonly callbackUrl?: string;
  readonly listener: SignInCallbackListener;
  readonly reconsent?: boolean;
  readonly fetch?: Fetch;
  /** The flow expires after this long: default five minutes. */
  readonly lifetimeMs?: number;
  /** Current time in milliseconds, for checking the ID token's expiry. */
  readonly now?: () => number;
}

/** Another service's code grant run by the same flow; see `ChatGptSignIn.authorize`. */
export interface GrantSignInOptions<R> {
  readonly grant: OAuthGrant<R>;
  readonly callbackUrl?: string;
  readonly listener: SignInCallbackListener;
  readonly fetch?: Fetch;
  readonly lifetimeMs?: number;
  readonly now?: () => number;
}

type SignInOptions<R> = ChatGptSignInOptions | GrantSignInOptions<R>;

export interface ChatGptSignInResult {
  readonly account: ChatGptAccount;
  readonly accessToken: string;
  readonly expiresIn: number | null;
}

interface Callback {
  readonly code: string;
  readonly clientId?: string;
}

/**
 * A single-use loopback OAuth authorization with PKCE. The caller opens `url`, then awaits
 * `finish()`, and disposes the flow when it is cancelled; it disposes itself when it expires.
 * ChatGPT and the model providers are built in; `authorize` runs any other service's grant.
 */
export class ChatGptSignIn<R = ChatGptSignInResult> {
  readonly url: string;
  private readonly verifier = random();
  private readonly state = random();
  private readonly nonce = random();
  private readonly controller = new AbortController();
  private readonly callback: Promise<Callback>;
  private readonly server?: SignInCallbackListening;
  private readonly redirect: string;
  private readonly expiry: ReturnType<typeof setTimeout>;
  private settle!: { resolve(value: Callback): void; reject(error: Error): void };
  private delivered = false;
  private used = false;

  private constructor(private readonly options: SignInOptions<R>) {
    this.callback = new Promise<Callback>((resolve, reject) => {
      this.settle = { resolve, reject };
    });
    void this.callback.catch(() => {});

    const listener: SignInCallbackListener = options.listener;

    if (options.callbackUrl) this.redirect = options.callbackUrl;
    else {
      const port = 'grant' in options ? options.grant.loopbackPort : undefined;

      this.server = listener.listen((params) => {
        const accepted = this.receive(params);

        return new Response(signInCallbackPage(accepted), {
          status: accepted ? 200 : 400,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'referrer-policy': 'no-referrer'
          }
        });
      }, port);
      this.redirect = this.server.url;
    }

    this.url = this.authorizeUrl();
    this.expiry = setTimeout(
      () => this.dispose(new Error('Sign-in expired')),
      options.lifetimeMs ?? 300_000
    );
    this.expiry.unref?.();
  }

  static start(options: ChatGptSignInOptions): ChatGptSignIn {
    new URL(issuerUrl(options.issuer, '/api/accounts/authorize'));

    if (
      (options.provider ?? 'chatgpt') === 'chatgpt' &&
      options.callbackUrl !== undefined &&
      !loopbackCallbackUrlSchema.safeParse(options.callbackUrl).success
    )
      throw new StudyError('unsupported', 'OpenAI returns ChatGPT sign-in only to loopback');

    return new ChatGptSignIn(ChatGptSignIn.checked(options));
  }

  /** Runs `grant` through the same redirect, state and PKCE handling as ChatGPT sign-in. */
  static authorize<R>(options: GrantSignInOptions<R>): ChatGptSignIn<R> {
    return new ChatGptSignIn(ChatGptSignIn.checked(options));
  }

  private static checked<O extends SignInOptions<unknown>>(options: O): O {
    const listener: SignInCallbackListener = options.listener;

    if (options.callbackUrl !== undefined && !listener.receives(options.callbackUrl))
      throw new StudyError('invalid_input', 'Invalid sign-in callback');

    return options;
  }

  /** The flow has finished, expired or been cancelled and takes no more callbacks. */
  get closed(): boolean {
    return this.controller.signal.aborted;
  }

  /** Only the configured browser callback transport may submit the matching pending state. */
  acceptCallback(params: URLSearchParams): boolean {
    if (
      !this.options.callbackUrl ||
      this.controller.signal.aborted ||
      params.get('state') !== this.state
    )
      return false;

    return this.receive(params);
  }

  dispose(reason: Error = new Error('Sign-in cancelled')): void {
    if (this.controller.signal.aborted) return;

    clearTimeout(this.expiry);
    this.controller.abort(reason);
    this.settle.reject(reason);

    // Stop taking callbacks while the accepted response finishes writing.
    this.server?.stop();
  }

  async finish(timeoutMs: number, signal?: AbortSignal): Promise<R> {
    if (this.used) throw new Error('Sign-in already finished');

    this.used = true;
    const abort = AbortSignal.any([
      this.controller.signal,
      AbortSignal.timeout(timeoutMs),
      ...(signal ? [signal] : [])
    ]);

    try {
      const callback = await Promise.race([this.callback, aborted(abort)]);

      return await this.exchange(callback, abort);
    } catch (error) {
      if (abort.aborted && !(error instanceof StudyError))
        throw abort.reason instanceof DOMException && abort.reason.name === 'TimeoutError'
          ? new StudyError('transient', 'Sign-in timed out')
          : abort.reason;

      throw error;
    } finally {
      this.dispose();
    }
  }

  private exchange(callback: Callback, abort: AbortSignal): Promise<R> {
    const options = this.options;
    const exchange = {
      request: options.fetch ?? fetch,
      code: callback.code,
      verifier: this.verifier,
      redirect: this.redirect,
      signal: abort,
      now: options.now?.() ?? Date.now()
    };

    if ('grant' in options) return options.grant.exchange(exchange);

    // Without a grant the options are ChatGPT's, and `start` typed the result as its own.
    return this.exchangeBuiltIn(options, callback, exchange) as Promise<R>;
  }

  private async exchangeBuiltIn(
    options: ChatGptSignInOptions,
    callback: Callback,
    exchange: GrantExchange
  ): Promise<ChatGptSignInResult> {
    const provider = options.provider;

    if (provider && provider !== 'chatgpt') return modelProviders[provider].exchange(exchange);

    const abort = exchange.signal;
    const clientId = callback.clientId ?? options.clientId ?? dynamicClient;

    if (clientId === dynamicClient) throw new StudyError('config', 'OpenAI issued no client id');

    const response = await exchange.request(
      issuerUrl(options.issuer, '/api/accounts/oauth/token'),
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json'
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: clientId,
          code: callback.code,
          code_verifier: this.verifier,
          redirect_uri: this.redirect,
          resource
        }).toString(),
        redirect: 'error',
        signal: abort
      }
    );

    TokenEndpointStatus.accept(response.status, 'Sign-in token exchange failed');

    return this.result(options, await readBounded(response, 1024 * 1024), clientId);
  }

  private receive(params: URLSearchParams): boolean {
    if (this.delivered) return false;

    if (params.get('state') !== this.state) {
      this.settle.reject(new Error('Sign-in state mismatch'));

      return false;
    }

    this.delivered = true;
    const code = params.get('code');

    if (!code || params.has('error')) {
      this.settle.reject(new Error('Sign-in declined'));

      return false;
    }

    this.settle.resolve({ code, clientId: params.get('client_id') ?? undefined });

    return true;
  }

  private authorizeUrl(): string {
    const options = this.options;
    const challenge = sha256().update(this.verifier).digest('base64url');
    const request = { redirect: this.redirect, state: this.state, challenge };

    if ('grant' in options) return options.grant.authorize(request);

    const provider = options.provider;

    if (provider && provider !== 'chatgpt') return modelProviders[provider].authorize(request);

    const clientId = options.clientId ?? dynamicClient;
    const url = new URL(issuerUrl(options.issuer, '/api/accounts/authorize'));
    const params: Record<string, string> = {
      response_type: 'code',
      client_id: clientId,
      redirect_uri: this.redirect,
      scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: this.state,
      nonce: this.nonce,
      resource,
      ext_agent_host_id: options.hostId
    };

    if (clientId === dynamicClient) params.agent_name_hint = 'Study';

    if (options.reconsent) params.force_reconsent = 'true';

    url.search = new URLSearchParams(params).toString();

    return url.toString();
  }

  private verifiedClaims(
    options: ChatGptSignInOptions,
    idToken: string | undefined,
    clientId: string
  ): Claims {
    const claims = readIdClaims(idToken);
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    const now = options.now?.() ?? Date.now();

    if (
      issuerUrl(claims.iss, '') !== issuerUrl(options.issuer, '') ||
      !audience.includes(clientId) ||
      claims.nonce !== this.nonce ||
      !claims.sub ||
      !(claims.exp > now / 1000)
    )
      throw new Error('Invalid ID token claims');

    return claims;
  }

  private result(
    options: ChatGptSignInOptions,
    bytes: Uint8Array,
    clientId: string
  ): ChatGptSignInResult {
    let tokens: z.output<typeof tokenSchema>;

    try {
      tokens = tokenSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
    } catch {
      throw new Error('Invalid sign-in token response');
    }

    const claims = this.verifiedClaims(options, tokens.id_token, clientId);

    if (!tokens.access_token) throw new Error('Empty ChatGPT access token');

    return {
      account: {
        subject: claims.sub,
        clientId,
        email: claims.email,
        sharing: !!tokens.scope?.split(/\s+/).includes('chatgpt.tokens.use.direct'),
        refreshToken: tokens.refresh_token ?? null
      },
      accessToken: tokens.access_token,
      expiresIn: tokens.expires_in ?? 3600
    };
  }
}

function aborted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

function readIdClaims(idToken: string | undefined): Claims {
  const payload = idToken?.split('.')[1];

  if (!payload) throw new Error('Invalid ID token');

  try {
    return claimsSchema.parse(
      JSON.parse(
        new TextDecoder().decode(Uint8Array.fromBase64(payload, { alphabet: 'base64url' }))
      )
    );
  } catch {
    throw new Error('Invalid ID token');
  }
}

export function signInCallbackPage(accepted: boolean): string {
  const key = accepted ? 'LlmChatGptBrowserDone' : 'LlmChatGptBrowserFailed';

  return `<!doctype html><meta charset=utf-8><title>Study</title><p>${[text('english', key), text('italian', key)].map((value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')).join('<br>')}</p>`;
}
