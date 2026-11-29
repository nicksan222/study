/** @file Runs the managed backup operation previewRestore. */

import type { BackupId } from '@study/contracts';
import type { ManagedBackups } from '@study/server';

import { backupOperation } from './backup-operation.ts';

export function previewRestore(backups: ManagedBackups) {
  return (input: { id: BackupId }) => backupOperation(() => backups.previewRestore(input.id));
}
