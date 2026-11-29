/** @file Runs the managed backup operation createBackup. */

import type { ManagedBackups } from '@study/server';

import { backupOperation } from './backup-operation.ts';

export function createBackup(backups: ManagedBackups) {
  return () => backupOperation(() => backups.create());
}
