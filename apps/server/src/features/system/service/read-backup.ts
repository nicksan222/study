/** @file Runs the managed backup operation readBackup. */

import type { BackupId } from '@study/contracts';
import type { ManagedBackups } from '@study/server';

import { backupOperation } from './backup-operation.ts';

export function readBackup(backups: ManagedBackups) {
  return (input: { id: BackupId }) => backupOperation(() => backups.read(input.id));
}
