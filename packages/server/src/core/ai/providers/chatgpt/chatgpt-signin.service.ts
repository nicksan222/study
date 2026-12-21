import { Injectable } from '@nestjs/common';

import { HttpFetch } from '#core/http';

import type { OAuthGrant } from '../model-provider.types.ts';
import { ChatGptSignIn, signInCallbackPage } from './chatgpt-signin.ts';
import type { ChatGptSignInOptions } from './chatgpt-signin.ts';
import { SignInCallbackListener } from './signin-callback-listener.ts';

export type { ChatGptSignIn } from './chatgpt-signin.ts';

/**
 * Starts loopback sign-in flows whose token requests go through `HttpFetch`: ChatGPT's and
 * the model providers' through `start`, any other service's code grant through `authorize`.
 */
@Injectable()
export class ChatGptSignInService {
  private readonly pending = new Set<ChatGptSignIn<unknown>>();

  constructor(
    private readonly http: HttpFetch,
    private readonly listener: SignInCallbackListener
  ) {}

  start(options: Omit<ChatGptSignInOptions, 'fetch' | 'listener'>): ChatGptSignIn {
    return this.track(
      ChatGptSignIn.start({ ...options, fetch: this.http.fetch, listener: this.listener })
    );
  }

  /** Runs `grant` with the redirect on `callbackUrl` when given, else on the loopback listener. */
  authorize<R>(grant: OAuthGrant<R>, callbackUrl?: string): ChatGptSignIn<R> {
    return this.track(
      ChatGptSignIn.authorize({
        grant,
        callbackUrl,
        fetch: this.http.fetch,
        listener: this.listener
      })
    );
  }

  /** Offers a browser-forwarded callback to the open flows; true when one accepted it. */
  deliver(params: URLSearchParams): boolean {
    const open = this.open();

    return open.some((signin: ChatGptSignIn<unknown>) => signin.acceptCallback(params));
  }

  /** The page the browser shows once the callback has been handled. */
  callbackPage(accepted: boolean): string {
    return signInCallbackPage(accepted);
  }

  private track<S extends ChatGptSignIn<unknown>>(signin: S): S {
    this.open();
    this.pending.add(signin);

    return signin;
  }

  /** Forgets finished, expired and cancelled flows and returns the rest. */
  private open(): ChatGptSignIn<unknown>[] {
    for (const signin of [...this.pending].filter((flow: ChatGptSignIn<unknown>) => flow.closed))
      this.pending.delete(signin);

    return [...this.pending];
  }
}
