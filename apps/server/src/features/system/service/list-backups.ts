/** @file Runs the managed backup operation listBackups. */

import type { ManagedBackups } from '@study/server';

import { backupOperation } from './backup-operation.ts';

export function listBackups(backups: ManagedBackups) {
  return () => backupOperation(() => backups.list());
}
