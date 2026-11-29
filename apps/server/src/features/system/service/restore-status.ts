/** @file Runs the managed backup operation restoreStatus. */

import type { ManagedBackups } from '@study/server';

import { backupOperation } from './backup-operation.ts';

export function restoreStatus(backups: ManagedBackups) {
  return () => backupOperation(() => backups.status());
}
