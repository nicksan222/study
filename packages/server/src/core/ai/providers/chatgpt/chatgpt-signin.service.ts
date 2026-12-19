import { Injectable } from '@nestjs/common';

import { HttpFetch } from '#core/http';

import { ChatGptSignIn, signInCallbackPage } from './chatgpt-signin.ts';
import type { ChatGptSignInOptions } from './chatgpt-signin.ts';
import { SignInCallbackListener } from './signin-callback-listener.ts';

export type { ChatGptSignIn } from './chatgpt-signin.ts';

/** Starts ChatGPT sign-in flows whose token requests go through `HttpFetch`. */
@Injectable()
export class ChatGptSignInService {
  constructor(
    private readonly http: HttpFetch,
    private readonly listener: SignInCallbackListener
  ) {}

  start(options: Omit<ChatGptSignInOptions, 'fetch' | 'listener'>): ChatGptSignIn {
    return ChatGptSignIn.start({ ...options, fetch: this.http.fetch, listener: this.listener });
  }

  /** The page the browser shows once the callback has been handled. */
  callbackPage(accepted: boolean): string {
    return signInCallbackPage(accepted);
  }
}
