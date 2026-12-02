/** @file Owns recordings within this feature. */

import type { postRecordingInputSchema, recordingPageInputSchema } from '@study/contracts';
import { atomic, publicationAtomic, pageById, storeOperation } from '@study/server';

import {
  RecordingPostSnapshotStore,
  RecordingPostStore,
  RecordingStore
} from '#server/features/recordings/store/index';
import type { finishRecordingPostInputSchema } from '#server/features/recordings/store/schemas';

type RecordingPageInput = typeof recordingPageInputSchema.Type;

const recordingPage = atomic((tx, input: RecordingPageInput) =>
  tx.store(RecordingStore).recordings(input)
);

export function recordingOperations() {
  return {
    recording: storeOperation(RecordingStore, 'recording'),
    recordingPost: storeOperation(RecordingPostStore, 'recordingPost'),
    recordingPostSnapshot: storeOperation(RecordingPostSnapshotStore, 'recordingPostSnapshot'),
    recordings: (input: RecordingPageInput) => pageById(recordingPage, input),
    createRecording: storeOperation(RecordingStore, 'createRecording'),
    appendRecording: storeOperation(RecordingStore, 'appendRecording'),
    deleteRecording: storeOperation(RecordingStore, 'deleteRecording'),
    postRecording: atomic((tx, input: typeof postRecordingInputSchema.Type) => {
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
    }),
    finishRecordingPost: publicationAtomic(
      (tx, input: typeof finishRecordingPostInputSchema.Type) => {
        tx.store(RecordingPostSnapshotStore).recordingPostSnapshot({
          requestId: input.requestId
        });

        return tx.store(RecordingPostStore).finishRecordingPost(input);
      }
    )
  };
}
