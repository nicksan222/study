/** @file Validates retained source assets during backup integrity checks. */

import type { Transaction } from '@study/server';

import { SourceBackupStore } from '#server/features/sources/store/backup';

export function validateBackup(tx: Transaction) {
  return tx.store(SourceBackupStore).backupAsset(undefined);
}
