/** @file Registers the system service operations and acquires shared resources. */

import { BackupStorage, defineService, useStore, WorkerLifecycle } from '@study/server';

import { HealthStore, SystemStore } from '#server/features/system/store/index';

import { acceptRestore } from './accept-restore.ts';
import { createBackup } from './create-backup.ts';
import { deleteBackup } from './delete-backup.ts';
import { discardRestoreRecovery } from './discard-restore-recovery.ts';
import { health } from './health.ts';
import { importBackup } from './import-backup.ts';
import { listBackups } from './list-backups.ts';
import { materialSearch } from './material-search.ts';
import { previewRestore } from './preview-restore.ts';
import { readBackup } from './read-backup.ts';
import { restoreStatus } from './restore-status.ts';
import { search } from './search.ts';

export const System = defineService('study/System', function* () {
  const { owner: backups } = yield* BackupStorage;
  const workers = yield* WorkerLifecycle;
  const store = yield* useStore(SystemStore);
  const healthStore = yield* useStore(HealthStore);

  return {
    createBackup: createBackup(backups),
    backups: listBackups(backups),
    readBackup: readBackup(backups),
    importBackup: importBackup(backups),
    deleteBackup: deleteBackup(backups),
    previewRestore: previewRestore(backups),
    acceptRestore: acceptRestore(backups),
    restoreStatus: restoreStatus(backups),
    discardRestoreRecovery: discardRestoreRecovery(backups),
    health: health(healthStore.health, workers),
    materialSearch: materialSearch(store.searches),
    search: search(store.searches),
    startWorkers: () => workers.start,
    stopWorkers: () => workers.stop
  };
});
