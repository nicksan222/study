/** @file Reads recordings and captured recording posts. */

import type { RecordingId, RecordingPageInput } from '@study/contracts';
import { atomic } from '@study/server';

import { RecordingsStore } from '#server/features/recordings/store/index';

export const recording = atomic((tx, id: RecordingId) => tx.store(RecordingsStore).recording(id));

export const recordings = atomic((tx, page: RecordingPageInput) =>
  tx.store(RecordingsStore).recordings(page)
);

export const recordingPost = atomic((tx, { requestId }: { requestId: string }) =>
  tx.store(RecordingsStore).recordingPost(requestId)
);

export const recordingPostSnapshot = atomic((tx, { requestId }: { requestId: string }) =>
  tx.store(RecordingsStore).recordingPostSnapshot(requestId)
);
