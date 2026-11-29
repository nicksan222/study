/** @file Returns only public fields from the persisted account. */

import { Effect } from 'effect';

import type { ReadAccount } from './read-account.ts';

export function publicAccount(read: ReadAccount) {
  return () =>
    read().pipe(
      Effect.map((account) =>
        account
          ? { subject: account.subject, email: account.email, sharing: account.sharing }
          : undefined
      )
    );
}
