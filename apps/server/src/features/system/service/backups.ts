/** @file Owns backups within this feature. */

import type { backupScopeSchema } from '@study/contracts';
import type { Transaction } from '@study/server';

import { BackupScopeStore } from '#server/features/system/store/backup';

export function backupScope(tx: Transaction) {
  return tx.store(BackupScopeStore).backupScope(undefined);
}

export function backupRestoreBlocked(scope: typeof backupScopeSchema.Type) {
  return scope.tombstones > 0 || scope.historyPrunes > 0;
}
