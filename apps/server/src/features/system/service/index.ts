/** @file Composes system application operations behind the feature boundary. */

import { defineService } from '@study/server';

import { systemBackupOperations } from './backups.ts';
import { systemOperations } from './system.ts';

export const System = defineService('study/System', function* () {
  return {
    ...(yield* systemBackupOperations()),
    ...(yield* systemOperations())
  };
});
