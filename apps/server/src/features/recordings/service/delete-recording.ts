/** @file Deletes a recording. */

import type { RecordingId } from '@study/contracts';
import { transaction } from '@study/server';

import { RecordingStore } from '#server/features/recordings/store/index';

export function deleteRecording(id: RecordingId) {
  return transaction((tx) => tx.store(RecordingStore).deleteRecording(id));
}
