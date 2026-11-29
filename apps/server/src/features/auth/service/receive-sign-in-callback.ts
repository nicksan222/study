/** @file Forwards a native callback to the active sign-in listener. */

import type { SignIn } from '@study/server';
import { Effect } from 'effect';

import type { SignInState } from './session.ts';

export function receiveSignInCallback(state: SignInState) {
  return (input: { search: string }) =>
    Effect.sync(() => {
      const signin: SignIn | undefined = state.active?.signin;

      return signin?.acceptCallback(new URLSearchParams(input.search)) ?? false;
    });
}
