/** @file Owns sign-in state for the lifetime of the Auth service layer. */

import { ChatGptSession, useStore } from '@study/server';
import type { SignIn } from '@study/server';
import { Effect } from 'effect';
import type { Scope } from 'effect';

import { AuthStore } from '#server/features/auth/store/index';

import { authFailure } from './errors.ts';
import { prepareShutdown } from './prepare-shutdown.ts';
import { readAccount } from './read-account.ts';

export type SignInState = {
  active: { id: string; signin: SignIn; scope: Scope.Closeable; finishing: boolean } | undefined;
  generation: number;
  closing: boolean;
  transition: boolean;
};

export const makeAuthSession = Effect.fnUntraced(function* () {
  const session = yield* ChatGptSession;
  const store = yield* useStore(AuthStore);
  const read = readAccount(store.findAccount);
  const state: SignInState = {
    active: undefined,
    generation: 0,
    closing: false,
    transition: false
  };

  yield* Effect.addFinalizer(() => prepareShutdown(state));

  const saved = yield* read();

  if (saved)
    yield* Effect.tryPromise({ try: () => session.manager.replace(saved), catch: authFailure });

  return { session, state, read };
});

export type AuthSession = Effect.Success<ReturnType<typeof makeAuthSession>>;
