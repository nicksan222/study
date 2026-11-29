/** @file Finishes a recording post within its publication guard. */

import { publicationTransaction } from '@study/server';

import {
  RecordingPostSnapshotStore,
  RecordingPostStore
} from '#server/features/recordings/store/index';
import type { finishRecordingPostInputSchema } from '#server/features/recordings/store/schemas';

export function finishRecordingPost(input: typeof finishRecordingPostInputSchema.Type) {
  return publicationTransaction((tx) => {
    tx.store(RecordingPostSnapshotStore).recordingPostSnapshot({
      requestId: input.requestId
    });

    return tx.store(RecordingPostStore).finishRecordingPost(input);
  });
}
