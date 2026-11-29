/** @file Copies completed note recordings and their audio inside the caller's transaction. */

import type { copyNoteContentSchema } from '@study/contracts';
import type { Transaction } from '@study/server';

import { RecordingCopyStore } from '#server/features/recordings/store/copy';

export function copyNotesInTransaction(tx: Transaction, input: typeof copyNoteContentSchema.Type) {
  return tx.store(RecordingCopyStore).copy(input);
}
