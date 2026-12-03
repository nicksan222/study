/** @file Owns backups within this feature. */

import type { BackupId, acceptRestoreSchema } from '@study/contracts';
import type { BackupStorage, Waiting } from '@study/server';

export function systemBackupOperations(waiting: Waiting<{ storage: typeof BackupStorage }>) {
  return {
    createBackup: waiting(async ({ storage }) => storage.owner.create()),
    backups: waiting(async ({ storage }) => storage.owner.list()),
    readBackup: waiting(async ({ storage }, input: { id: BackupId }) =>
      storage.owner.read(input.id)
    ),
    importBackup: waiting(async ({ storage }, input: { bytes: string }) =>
      storage.owner.import(input.bytes)
    ),
    deleteBackup: waiting(async ({ storage }, input: { id: BackupId }) =>
      storage.owner.delete(input.id)
    ),
    previewRestore: waiting(async ({ storage }, input: { id: BackupId }) =>
      storage.owner.previewRestore(input.id)
    ),
    acceptRestore: waiting(async ({ storage }, input: typeof acceptRestoreSchema.Type) =>
      storage.owner.accept(input)
    ),
    restoreStatus: waiting(async ({ storage }) => storage.owner.status()),
    discardRestoreRecovery: waiting(async ({ storage }) => storage.owner.discardRecovery())
  };
}
