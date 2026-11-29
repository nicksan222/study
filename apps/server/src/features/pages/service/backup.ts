/** @file Validates authored Page data during backup and restore. */

import type { Transaction } from '@study/server';

import { PageBackupStore } from '#server/features/pages/store/backup';

export function validateBackup(tx: Transaction) {
  return tx.store(PageBackupStore).backupPage(undefined);
}
