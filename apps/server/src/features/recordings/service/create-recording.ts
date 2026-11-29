/** @file Creates a recording for a note. */

import type { NoteId } from '@study/contracts';
import { transaction } from '@study/server';

import { RecordingStore } from '#server/features/recordings/store/index';

export function createRecording(id: NoteId) {
  return transaction((tx) => tx.store(RecordingStore).createRecording(id));
}
