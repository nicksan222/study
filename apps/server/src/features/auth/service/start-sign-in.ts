/** @file Starts a sign-in listener tied to the current request generation. */

import { acquireSignIn, transaction } from '@study/server';
import { Effect, Exit, Scope } from 'effect';

import { AuthStore } from '#server/features/auth/store/index';

import { cancelActiveSignIn } from './cancel-sign-in.ts';
import { authFailure, cancelled } from './errors.ts';
import type { AuthSession } from './session.ts';

export function startSignIn({ session: { issuer, hostId, request }, state }: AuthSession) {
  return (input: { reconsent?: boolean; callbackUrl?: string }) =>
    Effect.uninterruptibleMask(
      Effect.fnUntraced(function* (restore) {
        if (state.closing) return yield* Effect.fail(cancelled());

        const { version } = yield* cancelActiveSignIn(state);

        const resolvedHostId =
          hostId ?? (yield* transaction((tx) => tx.store(AuthStore).ensureHostId(undefined)));
        const scope = yield* Scope.make();

        const signin = yield* acquireSignIn({
          issuer,
          callbackUrl: input.callbackUrl,
          hostId: resolvedHostId,
          reconsent: input.reconsent,
          fetch: request
        }).pipe(Scope.provide(scope), Effect.mapError(authFailure));

        function* closeFailedSignIn() {
          if (state.active?.signin === signin) state.active = undefined;

          yield* Scope.close(scope, Exit.void);
        }

        return yield* restore(
          Effect.try({
            try: () => {
              if (state.closing || version !== state.generation) {
                throw cancelled();
              }

              const id = crypto.randomUUID();

              state.active = { id, signin, scope, finishing: false };

              return { url: signin.url, attemptId: id };
            },
            catch: authFailure
          })
        ).pipe(Effect.onError(() => Effect.gen(closeFailedSignIn)));
      })
    );
}
