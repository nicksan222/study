/** @file Seeds a stored ChatGPT account so the next application open restores it. */

import type { Account, ServerContext } from '@study/server';
import { Database, transaction } from '@study/server';
import { Effect } from 'effect';

import { AuthStore } from '#server/features/auth/store/index';

export const seedAccount = (store: ServerContext, account: Account) =>
  Effect.runPromise(
    transaction((tx) => tx.store(AuthStore).saveAccount(account)).pipe(
      Effect.provideService(Database, { store })
    )
  );
