/** @file Reports the public sign-in status. */

import { Effect } from 'effect';

import type { ReadAccount } from './read-account.ts';

export function status(read: ReadAccount) {
  return () =>
    read().pipe(
      Effect.map((account) => ({
        signedIn: !!account,
        email: account?.email ?? null,
        sharing: account?.sharing ?? false
      }))
    );
}
