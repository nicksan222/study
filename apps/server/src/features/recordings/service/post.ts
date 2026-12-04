/** @file Captures a recording for posting and records the posted result under the publication guard. */

import type { PostRecordingInput } from '@study/contracts';
import { atomic, publicationAtomic } from '@study/server';

import { RecordingsStore } from '#server/features/recordings/store/index';
import type { FinishRecordingPostInput } from '#server/features/recordings/store/posts';

/** Capture the post and request its publication in the same commit; a repeat returns it. */
export const postRecording = atomic((tx, input: PostRecordingInput) => {
  const store = tx.store(RecordingsStore);
  const requestId = crypto.randomUUID();
  const post = store.captureRecordingPost({ ...input, requestId });

  if (post.requestId === requestId) {
    const snapshot = store.recordingPostSnapshot(requestId);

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

export const finishRecordingPost = publicationAtomic((tx, input: FinishRecordingPostInput) => {
  const store = tx.store(RecordingsStore);

  store.recordingPostSnapshot(input.requestId);

  return store.finishRecordingPost(input);
});
