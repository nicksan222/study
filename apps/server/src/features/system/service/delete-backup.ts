/** @file Runs the managed backup operation deleteBackup. */

import type { BackupId } from '@study/contracts';
import type { ManagedBackups } from '@study/server';

import { backupOperation } from './backup-operation.ts';

export function deleteBackup(backups: ManagedBackups) {
  return (input: { id: BackupId }) => backupOperation(() => backups.delete(input.id));
}
