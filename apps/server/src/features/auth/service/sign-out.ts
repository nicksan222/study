/** @file Ends the signed-in session and restores credentials if persistence fails. */

import { transaction } from '@study/server';
import { Effect } from 'effect';

import { AuthStore } from '#server/features/auth/store/index';

import { cancelActiveSignIn } from './cancel-sign-in.ts';
import { authFailure, invalid } from './errors.ts';
import type { AuthSession } from './session.ts';

export function signOut({ session: { manager }, state, read }: AuthSession) {
  function* signOutAccount() {
    if (state.closing || state.transition)
      return yield* Effect.fail(invalid('Auth transition in progress'));

    yield* cancelActiveSignIn(state);
    state.transition = true;

    function* removeAccount() {
      yield* Effect.tryPromise({ try: () => manager.signOut(), catch: authFailure });

      const before = yield* read();

      yield* transaction((tx) => tx.store(AuthStore).deleteAccount(undefined)).pipe(
        Effect.catch(
          Effect.fnUntraced(function* (error) {
            if (before)
              yield* Effect.tryPromise({
                try: () => manager.replace(before),
                catch: authFailure
              });

            return yield* Effect.fail(error);
          })
        )
      );
    }

    return yield* Effect.gen(removeAccount).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          state.transition = false;
        })
      )
    );
  }

  return () => Effect.uninterruptibleMask(() => Effect.gen(signOutAccount));
}
