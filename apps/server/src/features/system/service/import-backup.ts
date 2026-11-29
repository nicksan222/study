/** @file Runs the managed backup operation importBackup. */

import type { ManagedBackups } from '@study/server';

import { backupOperation } from './backup-operation.ts';

export function importBackup(backups: ManagedBackups) {
  return (input: { bytes: string }) => backupOperation(() => backups.import(input.bytes));
}
