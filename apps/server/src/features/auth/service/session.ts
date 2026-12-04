/** @file Owns ChatGPT sign-in attempts, the saved account and credential transitions. */

import { StudyError } from '@study/contracts';
import {
  acquireSignIn,
  atomic,
  ChatGptSession,
  invalid,
  normalizeError,
  transaction,
  waitingFor
} from '@study/server';
import type { Account, SignIn, Transaction } from '@study/server';
import { Effect, Scope } from 'effect';

import { AuthStore } from '#server/features/auth/store/index';

import { authApiKeyOperations } from './api-keys.ts';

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

const savedAccount = (tx: Transaction) => tx.store(AuthStore).account();

const saveAccount = (account: Account) => (tx: Transaction) =>
  tx.store(AuthStore).saveAccount(account);

const deleteAccount = (tx: Transaction) => tx.store(AuthStore).deleteAccount();

type Attempt = { readonly id: string; readonly signin: SignIn; finishing: boolean };

export function* makeAuth() {
  const { manager, issuer, hostId, request } = yield* ChatGptSession;
  // Listeners expire on their own; the service scope only bounds them at shutdown.
  const scope = yield* Effect.scope;

  let active: Attempt | undefined;
  let generation = 0;
  let closing = false;
  let transition = false;

  /** Drop the pending attempt, or only attempt `id` when given; true when one was dropped. */
  function cancel(id?: string) {
    if (id !== undefined && id !== active?.id) return false;

    generation++;
    active?.signin.dispose();
    active = undefined;

    return true;
  }

  /** Run one account change at a time. */
  async function transitioning<T>(work: () => Promise<T>) {
    if (closing || transition) invalid('Auth transition in progress');

    transition = true;

    try {
      return await work();
    } finally {
      transition = false;
    }
  }

  /** Put the manager back on `account`, signing out when that fails or there is none. */
  async function restoreManager(account: Account | undefined) {
    try {
      await (account ? manager.replace(account) : manager.signOut());
    } catch {
      await manager.signOut();
    }
  }

  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      closing = true;
      cancel();
    })
  );

  const saved = yield* transaction(savedAccount);

  if (saved) yield* Effect.tryPromise({ try: () => manager.replace(saved), catch: normalizeError });

  const waiting = yield* waitingFor({
    listen: (options: Parameters<typeof acquireSignIn>[0]) =>
      acquireSignIn(options).pipe(Scope.provide(scope), Effect.mapError(normalizeError))
  });

  return {
    prepareShutdown: waiting(async () => {
      closing = true;
      cancel();
    }),
    credentialGeneration: atomic((tx) => tx.store(AuthStore).credentialGeneration()),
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
    startSignIn: waiting(
      async ({ protect }, input: { reconsent?: boolean; callbackUrl?: string }) =>
        protect(async ({ listen, atomic }) => {
          if (closing) throw cancelled();

          cancel();
          const version = generation;
          const signin = await listen({
            issuer,
            callbackUrl: input.callbackUrl,
            hostId: hostId ?? atomic((tx) => tx.store(AuthStore).ensureHostId()),
            reconsent: input.reconsent,
            fetch: request
          });

          if (closing || version !== generation) {
            signin.dispose();

            throw cancelled();
          }

          active = { id: crypto.randomUUID(), signin, finishing: false };

          return { url: signin.url, attemptId: active.id };
        })
    ),
    receiveSignInCallback: waiting(
      async (_context, input: { search: string }) =>
        active?.signin.acceptCallback(new URLSearchParams(input.search)) ?? false
    ),
    finishSignIn: waiting(async ({ defer, protect, signal }, input: { attemptId: string }) => {
      const attempt = active;

      if (!attempt || attempt.id !== input.attemptId) invalid('Unknown sign-in attempt');

      if (attempt.finishing) invalid('Sign-in is already finishing');

      attempt.finishing = true;
      defer(async () => {
        if (active === attempt) active = undefined;

        attempt.signin.dispose();
      });

      const stale = () => closing || active !== attempt;
      const result = await attempt.signin.finish(300_000, signal).catch((error: unknown) => {
        throw stale() ? cancelled() : error;
      });

      return protect(async ({ atomic }) => {
        if (stale()) throw cancelled();

        return transitioning(async () => {
          const before = atomic(savedAccount);

          await manager.replace(result.account, result);

          const after = atomic(savedAccount);
          const account = withRotatedToken(result.account, before, after);

          try {
            if (stale()) throw cancelled();

            atomic(saveAccount(account));
          } catch (error) {
            await restoreManager(after);

            throw error;
          }

          return { signedIn: true, email: account.email ?? null, sharing: account.sharing };
        });
      });
    }),
    cancelSignIn: waiting(async (_context, input: { attemptId?: string }) =>
      cancel(input.attemptId)
    ),
    signOut: waiting(async ({ protect }) =>
      protect(async ({ atomic }) =>
        transitioning(async () => {
          cancel();
          await manager.signOut();

          const before = atomic(savedAccount);

          try {
            atomic(deleteAccount);
          } catch (error) {
            if (before) await manager.replace(before);

            throw error;
          }
        })
      )
    ),
    rotateRefreshToken: atomic((tx, input: { previous: Account; token: string }) => {
      const saved = savedAccount(tx);

      if (!saved) invalid('Sign-in changed during refresh');

      const next = { ...input.previous, refreshToken: input.token };

      if (same(saved, next)) return;

      if (!same(saved, input.previous)) invalid('Sign-in changed during refresh');

      tx.store(AuthStore).saveAccount(next);
    }),
    ...authApiKeyOperations()
  };
}
