/** @file Creates, appends to and deletes open recordings. */

import type { AppendRecordingInput, NoteId, RecordingId } from '@study/contracts';
import { atomic } from '@study/server';

import { RecordingsStore } from '#server/features/recordings/store/index';

export const createRecording = atomic((tx, note: NoteId) =>
  tx.store(RecordingsStore).createRecording(note)
);

export const appendRecording = atomic((tx, input: AppendRecordingInput) =>
  tx.store(RecordingsStore).appendRecording(input)
);

export const deleteRecording = atomic((tx, id: RecordingId) =>
  tx.store(RecordingsStore).deleteRecording(id)
);
