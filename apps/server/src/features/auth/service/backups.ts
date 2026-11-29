/** @file Removes account credentials and validates that backups are sanitized. */

import type { Transaction } from '@study/server';

import { AuthBackupStore, AuthStore } from '#server/features/auth/store/index';

export function validateBackup(tx: Transaction) {
  return tx.store(AuthBackupStore).backupSanitized(undefined);
}

export function sanitizeBackup(tx: Transaction) {
  return tx.store(AuthStore).sanitizeBackup(undefined);
}
