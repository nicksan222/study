/** @file Decodes the account from private Auth storage. */

import { decodeAccount } from '@study/server';
import type { useStore } from '@study/server';
import { Effect, Option } from 'effect';

import type { AuthStore } from '#server/features/auth/store/index';

type AccountReads = Effect.Success<ReturnType<typeof useStore<typeof AuthStore>>>;

export function readAccount(findAccount: AccountReads['findAccount']) {
  return () =>
    findAccount(undefined).pipe(
      Effect.map((value) => (Option.isSome(value) ? decodeAccount(value.value) : undefined))
    );
}

export type ReadAccount = ReturnType<typeof readAccount>;
