/** @file Cancels a matching sign-in and closes its callback scope. */

import { Effect, Exit, Scope } from 'effect';

import type { SignInState } from './session.ts';

export const cancelActiveSignIn = Effect.fnUntraced(function* (state: SignInState, id?: string) {
  if (id !== undefined && id !== state.active?.id)
    return { cancelled: false, version: state.generation };

  state.generation++;

  const attempt = state.active;
  const version = state.generation;

  state.active = undefined;

  if (attempt) yield* Scope.close(attempt.scope, Exit.void);

  return { cancelled: true, version };
});

export function cancelSignIn(state: SignInState) {
  return (input: { attemptId?: string }) =>
    cancelActiveSignIn(state, input.attemptId).pipe(Effect.map((result) => result.cancelled));
}
