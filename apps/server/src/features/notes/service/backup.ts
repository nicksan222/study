/** @file Validates note data during backup and restore. */

import type { Transaction } from '@study/server';

import { NoteBackupStore } from '#server/features/notes/store/backup';

export function validateBackup(tx: Transaction, requireRetired = false) {
  return tx.store(NoteBackupStore).backupNote(requireRetired);
}
