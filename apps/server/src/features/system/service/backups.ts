/** @file Owns backups within this feature. */

import type { BackupId, acceptRestoreSchema, backupScopeSchema } from '@study/contracts';
import { BackupStorage, normalizeError } from '@study/server';
import type { ManagedBackups, Transaction } from '@study/server';
import { Effect } from 'effect';

import { BackupScopeStore } from '#server/features/system/store/backup';

export function backupScope(tx: Transaction) {
  return tx.store(BackupScopeStore).backupScope(undefined);
}

export function backupRestoreBlocked(scope: typeof backupScopeSchema.Type) {
  return scope.tombstones > 0 || scope.historyPrunes > 0;
}

export function* systemBackupOperations() {
  const storage = yield* BackupStorage;

  const backups: ManagedBackups = storage.owner;

  const backupOperation = <A>(tryOperation: () => Promise<A>) =>
    Effect.tryPromise({ try: tryOperation, catch: normalizeError });

  return {
    createBackup: () => backupOperation(() => backups.create()),
    backups: () => backupOperation(() => backups.list()),
    readBackup: (input: { id: BackupId }) => backupOperation(() => backups.read(input.id)),
    importBackup: (input: { bytes: string }) => backupOperation(() => backups.import(input.bytes)),
    deleteBackup: (input: { id: BackupId }) => backupOperation(() => backups.delete(input.id)),
    previewRestore: (input: { id: BackupId }) =>
      backupOperation(() => backups.previewRestore(input.id)),
    acceptRestore: (input: typeof acceptRestoreSchema.Type) =>
      backupOperation(() => backups.accept(input)),
    restoreStatus: () => backupOperation(() => backups.status()),
    discardRestoreRecovery: () => backupOperation(() => backups.discardRecovery())
  };
}
