/** @file Owns ChatGPT sign-in attempts, the saved account and credential transitions. */

import { StudyError } from '@study/contracts';
import {
  acquireSignIn,
  atomic,
  decodeAccount,
  encodeAccount,
  ChatGptSession,
  transaction,
  waitingFor
} from '@study/server';
import type { Account, SignIn, Transaction } from '@study/server';
import { Effect, Exit, Option, Scope } from 'effect';

import { AuthGenerationStore, AuthStore } from '#server/features/auth/store/index';

import { authApiKeyOperations } from './api-keys.ts';
import { authFailure, invalid } from './errors.ts';

const same = (a: Account, b: Account) =>
  a.subject === b.subject &&
  a.clientId === b.clientId &&
  a.refreshToken === b.refreshToken &&
  a.sharing === b.sharing &&
  a.email === b.email;

/**
 * Keeps the refresh token the manager rotated while replacing the saved account with the same
 * account, so the newer token is not overwritten by the stale one from sign-in.
 */
function withRotatedToken(account: Account, before?: Account, after?: Account): Account {
  return before && after && same(before, account) && !same(before, after)
    ? { ...account, refreshToken: after.refreshToken }
    : account;
}

const cancelled = () => new StudyError('cancelled', 'Sign-in cancelled');

function savedAccount(tx: Transaction) {
  const value = tx.store(AuthStore).findAccount(undefined);

  return Option.isSome(value) ? decodeAccount(value.value) : undefined;
}

export function* makeAuth() {
  const { manager, issuer, hostId, request } = yield* ChatGptSession;

  let active:
    | { id: string; signin: SignIn; scope: Scope.Closeable; finishing: boolean }
    | undefined;

  let generation = 0;

  let closing = false;

  let transition = false;

  const cancel = Effect.fnUntraced(function* (id?: string) {
    if (id !== undefined && id !== active?.id) return { cancelled: false, version: generation };

    generation++;

    const attempt = active;

    const version = generation;

    active = undefined;

    if (attempt) yield* Scope.close(attempt.scope, Exit.void);

    return { cancelled: true, version };
  });

  yield* Effect.addFinalizer(
    Effect.fnUntraced(function* () {
      closing = true;
      yield* cancel();
    })
  );

  const saved = yield* transaction(savedAccount);

  if (saved) yield* Effect.tryPromise({ try: () => manager.replace(saved), catch: authFailure });

  const waiting = yield* waitingFor({
    attempts: Effect.succeed({
      cancel,
      close: (scope: Scope.Closeable) => Scope.close(scope, Exit.void)
    })
  });

  async function managed<T>(work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      throw authFailure(error);
    }
  }

  /** Puts the credential manager back on the saved account, signing out when that fails. */
  async function restoreManager(saved: Account | undefined) {
    try {
      await managed(() => (saved ? manager.replace(saved) : manager.signOut()));
    } catch {
      await managed(() => manager.signOut());
    }
  }

  return {
    prepareShutdown: waiting(async ({ attempts }) => {
      closing = true;
      await attempts.cancel();
    }),
    credentialGeneration: atomic((tx) =>
      tx.store(AuthGenerationStore).credentialGeneration(undefined)
    ),
    status: atomic((tx) => {
      const account = savedAccount(tx);

      return {
        signedIn: !!account,
        email: account?.email ?? null,
        sharing: account?.sharing ?? false
      };
    }),
    publicAccount: atomic((tx) => {
      const account = savedAccount(tx);

      return account
        ? { subject: account.subject, email: account.email, sharing: account.sharing }
        : undefined;
    }),
    startSignIn: (input: { reconsent?: boolean; callbackUrl?: string }) =>
      Effect.uninterruptibleMask(
        Effect.fnUntraced(function* (restore) {
          if (closing) return yield* Effect.fail(cancelled());

          const { version } = yield* cancel();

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
            if (active?.signin === signin) active = undefined;

            yield* Scope.close(scope, Exit.void);
          }

          return yield* restore(
            Effect.try({
              try: () => {
                if (closing || version !== generation) {
                  throw cancelled();
                }

                const id = crypto.randomUUID();

                active = { id, signin, scope, finishing: false };

                return { url: signin.url, attemptId: id };
              },
              catch: authFailure
            })
          ).pipe(Effect.onError(() => Effect.gen(closeFailedSignIn)));
        })
      ),
    receiveSignInCallback: waiting(async (_context, input: { search: string }) => {
      const signin: SignIn | undefined = active?.signin;

      return signin?.acceptCallback(new URLSearchParams(input.search)) ?? false;
    }),
    finishSignIn: waiting(async ({ defer, protect, signal }, input: { attemptId: string }) => {
      const attempt = active;

      if (!attempt || attempt.id !== input.attemptId) throw invalid('Unknown sign-in attempt');

      if (attempt.finishing) throw invalid('Sign-in is already finishing');

      attempt.finishing = true;

      defer(async ({ attempts }) => {
        if (active === attempt) active = undefined;

        await attempts.close(attempt.scope);
      });

      const result = await attempt.signin.finish(300_000, signal).catch((error: unknown) => {
        throw closing || active !== attempt ? cancelled() : authFailure(error);
      });

      return protect(async ({ atomic }) => {
        if (closing || active !== attempt) throw cancelled();

        if (transition) throw invalid('Sign-in transition in progress');

        transition = true;

        try {
          const before = atomic(savedAccount);

          await managed(() => manager.replace(result.account, result));

          const after = atomic(savedAccount);

          const account = withRotatedToken(result.account, before, after);

          try {
            if (closing || active !== attempt) throw cancelled();

            atomic((tx) => tx.store(AuthStore).saveAccount(encodeAccount(account)));

            return { signedIn: true, email: account.email ?? null, sharing: account.sharing };
          } catch (error) {
            await restoreManager(after);

            throw error;
          }
        } finally {
          transition = false;
        }
      });
    }),
    cancelSignIn: waiting(
      async ({ attempts }, input: { attemptId?: string }) =>
        (await attempts.cancel(input.attemptId)).cancelled
    ),
    signOut: waiting(async ({ protect }) =>
      protect(async ({ attempts, atomic }) => {
        if (closing || transition) throw invalid('Auth transition in progress');

        await attempts.cancel();
        transition = true;

        try {
          await managed(() => manager.signOut());

          const before = atomic(savedAccount);

          try {
            atomic((tx) => tx.store(AuthStore).deleteAccount(undefined));
          } catch (error) {
            if (before) await managed(() => manager.replace(before));

            throw error;
          }
        } finally {
          transition = false;
        }
      })
    ),
    rotateRefreshToken: atomic((tx, input: { previous: Account; token: string }) => {
      const saved = savedAccount(tx);

      if (!saved) throw invalid('Sign-in changed during refresh');

      const next = { ...input.previous, refreshToken: input.token };

      if (same(saved, next)) return;

      if (!same(saved, input.previous)) throw invalid('Sign-in changed during refresh');

      tx.store(AuthStore).saveAccount(encodeAccount(next));
    }),
    ...authApiKeyOperations()
  };
}
