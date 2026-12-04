/** @file Reads recordings and captured recording posts. */

import { atomic, storeOperations } from '@study/server';

import { RecordingsStore } from '#server/features/recordings/store/index';

export const { recording, recordings } = storeOperations(
  RecordingsStore,
  'recording',
  'recordings'
);

export const recordingPost = atomic((tx, { requestId }: { requestId: string }) =>
  tx.store(RecordingsStore).recordingPost(requestId)
);

export const recordingPostSnapshot = atomic((tx, { requestId }: { requestId: string }) =>
  tx.store(RecordingsStore).recordingPostSnapshot(requestId)
);
