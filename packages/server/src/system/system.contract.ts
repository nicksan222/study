import { z } from 'zod';

import { allDependencies, changeSchema, mutation, query, stream } from '../api/protocol.ts';
import {
  acceptRestoreSchema,
  backupInputSchema,
  importBackupInputSchema
} from './dto/backup-inputs.dto.ts';
import { searchInputSchema } from './dto/search.dto.ts';
import {
  backupBytesSchema,
  backupManifestSchema,
  libraryFileSchema,
  listedBackupSchema,
  restorePreviewSchema,
  restoreStatusSchema
} from './entities/backup.entity.ts';
import { healthSchema } from './entities/health.entity.ts';
import { searchResultSchema } from './entities/search.entity.ts';

const reads = { dependencies: allDependencies, refresh: 'external' } as const;

const external = { changes: 'external' } as const;

const none = z.object({});

export const systemContract = {
  createBackup: mutation(none, backupManifestSchema, external),
  listBackups: query(none, z.array(listedBackupSchema), reads),
  readBackup: query(backupInputSchema, backupBytesSchema, reads),
  importBackup: mutation(importBackupInputSchema, backupManifestSchema, external),
  deleteBackup: mutation(backupInputSchema, z.void(), external),
  previewRestore: mutation(backupInputSchema, restorePreviewSchema, external),
  acceptRestore: mutation(acceptRestoreSchema, restoreStatusSchema, { changes: ['system'] }),
  restoreStatus: query(none, restoreStatusSchema, reads),
  discardRestoreRecovery: mutation(none, z.void(), external),
  exportLibrary: query(none, libraryFileSchema, reads),
  /** Stages the file for the next boot; the caller reloads to run on it. */
  importLibrary: mutation(libraryFileSchema, z.void(), external),
  health: query(none, healthSchema, reads),
  search: query(searchInputSchema, searchResultSchema, reads),
  startWorkers: mutation(none, z.void(), external),
  stopWorkers: mutation(none, z.void(), external),
  /** Scopes of each committed change, for as long as the client listens. */
  changes: stream(none, changeSchema)
};
