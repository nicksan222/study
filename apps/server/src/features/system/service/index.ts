/** @file Composes system application operations behind the feature boundary. */

import type { backupScopeSchema } from '@study/contracts';
import { BackupStorage, defineService, WorkerLifecycle } from '@study/server';
import type { Transaction } from '@study/server';
import { Effect } from 'effect';

import { BackupScopeStore } from '#server/features/system/store/backup';

import { systemBackupOperations } from './backups.ts';
import { systemOperations } from './system.ts';
import type { Workers } from './system.ts';

export const System = defineService(
  'study/System',
  {
    storage: BackupStorage,
    workers: Effect.map(
      WorkerLifecycle,
      (lifecycle): Workers => ({
        started: () => lifecycle.started,
        start: () => lifecycle.start,
        stop: () => lifecycle.stop
      })
    )
  },
  (waiting) => ({
    ...systemBackupOperations(waiting),
    ...systemOperations(waiting)
  }),
  {
    backupScope: (tx: Transaction) => tx.store(BackupScopeStore).backupScope(undefined),
    backupRestoreBlocked: (scope: typeof backupScopeSchema.Type) =>
      scope.tombstones > 0 || scope.historyPrunes > 0
  }
);
