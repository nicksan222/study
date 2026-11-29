/** @file Runs the managed backup operation discardRestoreRecovery. */

import type { ManagedBackups } from '@study/server';

import { backupOperation } from './backup-operation.ts';

export function discardRestoreRecovery(backups: ManagedBackups) {
  return () => backupOperation(() => backups.discardRecovery());
}
