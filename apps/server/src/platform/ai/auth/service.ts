/** @file Defines the runtime-owned ChatGPT session capability consumed by authentication and AI services. It carries the session manager and host/provider configuration without owning account persistence. */

import { Context } from 'effect';

import type { AuthManager } from '#server/platform/ai/providers/chatgpt/session';

/** Runtime-owned provider session; account persistence and sign-in behavior belong to Auth. */
export class ChatGptSession extends Context.Service<
  ChatGptSession,
  {
    readonly manager: AuthManager;
    readonly issuer: string;
    readonly hostId?: string;
    readonly request?: (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>;
  }
>()('study/ChatGptSession') {}
