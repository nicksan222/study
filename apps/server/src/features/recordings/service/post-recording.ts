/** @file Captures a recording post and requests its processing. */

import type { postRecordingInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import {
  RecordingPostSnapshotStore,
  RecordingPostStore
} from '#server/features/recordings/store/index';

export function postRecording(input: typeof postRecordingInputSchema.Type) {
  return transaction((tx) => {
    const requestId = crypto.randomUUID();
    const post = tx.store(RecordingPostStore).captureRecordingPost({ ...input, requestId });

    if (post.requestId === requestId) {
      const snapshot = tx.store(RecordingPostSnapshotStore).recordingPostSnapshot({ requestId });

      tx.emit({
        type: 'RecordingPostRequested',
        eventId: requestId,
        requestId,
        recordingId: snapshot.recordingId,
        noteId: snapshot.noteId,
        projectId: snapshot.projectId,
        causationId: null,
        correlationId: requestId,
        inputVersion: 1,
        depth: 0
      });
    }

    return post;
  });
}
