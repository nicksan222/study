/** @file Owns recordings within this feature. */

import type {
  NoteId,
  RecordingId,
  appendRecordingInputSchema,
  postRecordingInputSchema,
  recordingPageInputSchema
} from '@study/contracts';
import { atomic, publicationTransaction, pageById } from '@study/server';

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
    recording: atomic((tx, id: RecordingId) => tx.store(RecordingStore).recording(id)),
    recordingPost: atomic((tx, input: { requestId: string }) =>
      tx.store(RecordingPostStore).recordingPost(input)
    ),
    recordingPostSnapshot: atomic((tx, input: { requestId: string }) =>
      tx.store(RecordingPostSnapshotStore).recordingPostSnapshot(input)
    ),
    recordings: (input: RecordingPageInput) => pageById(recordingPage, input),
    createRecording: atomic((tx, id: NoteId) => tx.store(RecordingStore).createRecording(id)),
    appendRecording: atomic((tx, input: typeof appendRecordingInputSchema.Type) =>
      tx.store(RecordingStore).appendRecording(input)
    ),
    deleteRecording: atomic((tx, id: RecordingId) => tx.store(RecordingStore).deleteRecording(id)),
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
    finishRecordingPost: (input: typeof finishRecordingPostInputSchema.Type) =>
      publicationTransaction((tx) => {
        tx.store(RecordingPostSnapshotStore).recordingPostSnapshot({
          requestId: input.requestId
        });

        return tx.store(RecordingPostStore).finishRecordingPost(input);
      })
  };
}
