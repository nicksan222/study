/** @file Reads the recorded model catalog identities. */

import { Effect } from 'effect';

import type { ModelSnapshotRead } from './model-reads.ts';

export function catalogIdentities(snapshot: ModelSnapshotRead) {
  return () => snapshot(undefined).pipe(Effect.map((state) => state.identities ?? {}));
}
