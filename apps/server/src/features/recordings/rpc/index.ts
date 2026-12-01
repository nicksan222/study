/** @file Maps the recording RPC contract to recording service operations. */

import { RecordingsRpc } from '@study/contracts';
import { defineRpc } from '@study/server';

import { Recordings } from '#server/features/recordings/service/index';

export const RecordingsRpcLive = defineRpc(
  RecordingsRpc,
  { recordings: Recordings },
  ({ recordings }) => ({
    'recordings.createRecording': ({ id }) => recordings.createRecording(id),
    'recordings.recording': ({ id }) => recordings.recording(id),
    'recordings.deleteRecording': ({ id }) => recordings.deleteRecording(id)
  })
);
