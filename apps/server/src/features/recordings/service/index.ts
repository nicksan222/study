/** @file Composes recordings application operations behind the feature boundary. */

import { defineService, useStore } from '@study/server';

import {
  RecordingPostSnapshotStore,
  RecordingPostStore,
  RecordingStore
} from '#server/features/recordings/store/index';

import { appendRecording } from './append-recording.ts';
import { createRecording } from './create-recording.ts';
import { deleteRecording } from './delete-recording.ts';
import { finishRecordingPost } from './finish-recording-post.ts';
import { makeListRecordings } from './list-recordings.ts';
import { postRecording } from './post-recording.ts';

export const Recordings = defineService('study/Recordings', function* () {
  const recordings = yield* useStore(RecordingStore);
  const posts = yield* useStore(RecordingPostStore);
  const snapshots = yield* useStore(RecordingPostSnapshotStore);

  return {
    appendRecording,
    createRecording,
    deleteRecording,
    finishRecordingPost,
    postRecording,
    recording: recordings.recording,
    recordingPost: posts.recordingPost,
    recordingPostSnapshot: snapshots.recordingPostSnapshot,
    recordings: yield* makeListRecordings
  };
});
