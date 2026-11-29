/** @file Closes Auth to new sign-ins and tears down the current listener. */

import { Effect } from 'effect';

import { cancelActiveSignIn } from './cancel-sign-in.ts';
import type { SignInState } from './session.ts';

export const prepareShutdown = Effect.fnUntraced(function* (state: SignInState) {
  state.closing = true;
  yield* cancelActiveSignIn(state);
});
