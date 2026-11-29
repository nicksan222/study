/** @file Appends PCM samples to a recording. */

import type { appendRecordingInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { RecordingStore } from '#server/features/recordings/store/index';

export function appendRecording(input: typeof appendRecordingInputSchema.Type) {
  return transaction((tx) => tx.store(RecordingStore).appendRecording(input));
}
