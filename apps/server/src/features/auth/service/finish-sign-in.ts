/** @file Completes the active sign-in and atomically persists its credentials. */

import type { StudyError } from '@study/contracts';
import { encodeAccount, transaction } from '@study/server';
import { Effect, Exit, Scope } from 'effect';

import { AuthStore } from '#server/features/auth/store/index';

import { authFailure, cancelled, invalid } from './errors.ts';
import { sameAccount } from './same-account.ts';
import type { AuthSession } from './session.ts';

export function finishSignIn({ session: { manager }, state, read }: AuthSession) {
  function* finishActiveSignIn(input: { attemptId: string }) {
    const attempt = state.active;

    if (!attempt || attempt.id !== input.attemptId)
      return yield* Effect.fail(invalid('Unknown sign-in attempt'));

    if (attempt.finishing) return yield* Effect.fail(invalid('Sign-in is already finishing'));

    attempt.finishing = true;

    return yield* Effect.gen(function* () {
      const result = yield* Effect.tryPromise({
        try: (signal) => attempt.signin.finish(300_000, signal),
        catch: (e) => (state.closing || state.active !== attempt ? cancelled() : authFailure(e))
      });

      function* completeSignIn() {
        if (state.closing || state.active !== attempt) return yield* Effect.fail(cancelled());

        if (state.transition) return yield* Effect.fail(invalid('Sign-in transition in progress'));

        state.transition = true;

        function* replaceAndPersistAccount() {
          const before = yield* read();

          yield* Effect.tryPromise({
            try: () => manager.replace(result.account, result),
            catch: authFailure
          });

          const after = yield* read();

          const account =
            before && after && sameAccount(before, result.account) && !sameAccount(before, after)
              ? { ...result.account, refreshToken: after.refreshToken }
              : result.account;

          const persist = Effect.gen(function* () {
            if (state.closing || state.active !== attempt) return yield* Effect.fail(cancelled());

            yield* transaction((tx) => tx.store(AuthStore).saveAccount(encodeAccount(account)));

            return { signedIn: true, email: account.email ?? null, sharing: account.sharing };
          });

          function* restorePreviousAccount(error: StudyError) {
            yield* Effect.tryPromise({
              try: () => (after ? manager.replace(after) : manager.signOut()),
              catch: authFailure
            }).pipe(
              Effect.catch(() =>
                Effect.tryPromise({
                  try: () => manager.signOut(),
                  catch: authFailure
                })
              )
            );

            return yield* Effect.fail(error);
          }

          return yield* persist.pipe(
            Effect.catch((error) => Effect.gen(() => restorePreviousAccount(error)))
          );
        }

        return yield* Effect.gen(replaceAndPersistAccount).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              state.transition = false;
            })
          )
        );
      }

      return yield* Effect.uninterruptibleMask(() => Effect.gen(completeSignIn));
    }).pipe(
      Effect.ensuring(
        Effect.gen(function* () {
          if (state.active === attempt) state.active = undefined;

          yield* Scope.close(attempt.scope, Exit.void);
        })
      )
    );
  }

  return (input: { attemptId: string }) => Effect.gen(() => finishActiveSignIn(input));
}
