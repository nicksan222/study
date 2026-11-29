/** @file Translates errors from managed backup storage into domain failures. */

import { normalizeError } from '@study/server';
import { Effect } from 'effect';

export function backupOperation<A>(run: () => Promise<A>) {
  return Effect.tryPromise({ try: run, catch: normalizeError });
}
