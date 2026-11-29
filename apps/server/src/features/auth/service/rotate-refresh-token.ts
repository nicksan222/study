/** @file Persists a refresh token only while its original account still owns the session. */

import { decodeAccount, encodeAccount, transaction } from '@study/server';
import type { Account } from '@study/server';
import { Option } from 'effect';

import { AuthStore } from '#server/features/auth/store/index';

import { invalid } from './errors.ts';
import { sameAccount } from './same-account.ts';

export const rotateRefreshToken = (input: { previous: Account; token: string }) =>
  transaction((tx) => {
    const value = tx.store(AuthStore).findAccount(undefined);

    const saved = Option.isSome(value) ? decodeAccount(value.value) : undefined;

    if (!saved) throw invalid('Sign-in changed during refresh');

    const next = { ...input.previous, refreshToken: input.token };

    if (sameAccount(saved, next)) return;

    if (!sameAccount(saved, input.previous)) throw invalid('Sign-in changed during refresh');

    tx.store(AuthStore).saveAccount(encodeAccount(next));
  });
