import { Injectable } from '@nestjs/common';

import { HttpFetch } from '../../../http/http-fetch.service.ts';
import { ChatGptSignIn, signInCallbackPage } from './chatgpt-signin.ts';
import type { ChatGptSignInOptions } from './chatgpt-signin.ts';

export type { ChatGptSignIn } from './chatgpt-signin.ts';

/** Starts ChatGPT sign-in flows whose token requests go through `HttpFetch`. */
@Injectable()
export class ChatGptSignInService {
  constructor(private readonly http: HttpFetch) {}

  start(options: Omit<ChatGptSignInOptions, 'fetch'>): ChatGptSignIn {
    return ChatGptSignIn.start({ ...options, fetch: this.http.fetch });
  }

  /** The page the browser shows once the callback has been handled. */
  callbackPage(accepted: boolean): string {
    return signInCallbackPage(accepted);
  }
}
