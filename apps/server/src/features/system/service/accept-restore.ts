/** @file Runs the managed backup operation acceptRestore. */

import type { acceptRestoreSchema } from '@study/contracts';
import type { ManagedBackups } from '@study/server';

import { backupOperation } from './backup-operation.ts';

export function acceptRestore(backups: ManagedBackups) {
  return (input: typeof acceptRestoreSchema.Type) => backupOperation(() => backups.accept(input));
}
