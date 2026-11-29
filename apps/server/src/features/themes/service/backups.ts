/** @file Validates theme definitions and their identities in a backup. */

import type { Transaction } from '@study/server';

import { ThemeBackupStore } from '#server/features/themes/store/index';

export function validateBackup(tx: Transaction) {
  return tx.store(ThemeBackupStore).backupTheme(undefined);
}
