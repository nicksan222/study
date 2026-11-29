/** @file Pages through unposted recordings. */

import type { recordingPageInputSchema } from '@study/contracts';
import { pageById, useStore } from '@study/server';
import { Effect } from 'effect';

import { RecordingStore } from '#server/features/recordings/store/index';

export const makeListRecordings = Effect.gen(function* () {
  const store = yield* useStore(RecordingStore);

  return (input: typeof recordingPageInputSchema.Type) => pageById(store.recordings, input);
});
