/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Composes public feature participants for isolated snapshot preparation and         │
 * │ restored content validation.                                                             │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Injects owner sanitization, retirement, integrity checks and replacement policy into   │
 * │   storage.                                                                               │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Features expose synchronous participants and never import runtime or another feature     │
 * │ private store.                                                                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { StudyError } from '@study/contracts';
import type { Db } from '@study/db';
import { ServerContext, Database, transaction, transactionDatabase } from '@study/server';
import type { SnapshotPolicy, Transaction } from '@study/server';
import { Effect } from 'effect';

import { sanitizeBackup, validateBackup } from '#server/features/auth/index';
import { validateBackup as validateMaterialsBackup } from '#server/features/materials/index';
import { validateBackup as validateNoteBackup } from '#server/features/notes/index';
import { validateBackup as validatePageBackup } from '#server/features/pages/index';
import { validateBackup as validateSourceBackup } from '#server/features/sources/index';
import { backupRestoreBlocked, backupScope } from '#server/features/system/index';
import { validateBackup as validateThemesBackup } from '#server/features/themes/index';

import { runNative } from './layers.ts';
import './database.ts';

function participate<A>(db: Db, operation: Effect.Effect<A, StudyError, Database>) {
  const context = new ServerContext(db);

  return runNative(operation.pipe(Effect.provideService(Database, { store: context })));
}

function validateContent(tx: Transaction) {
  validateMaterialsBackup(tx);
  validatePageBackup(tx);
  validateSourceBackup(tx);
  validateNoteBackup(tx);
  validateThemesBackup(tx);
}

export const backupPolicy: SnapshotPolicy = {
  prepare: (db) =>
    participate(
      db,
      transaction((tx) => {
        validateContent(tx);
        // Retain all admitted work and its execution persistence in the same snapshot.
        sanitizeBackup(tx);
      })
    ),
  validate: (db) =>
    participate(
      db,
      transaction((tx) => {
        validateContent(tx);

        if (!validateBackup(tx))
          throw new StudyError('invalid_input', 'Backup contains live authority');
      })
    ),
  blocksRestore: backupRestoreBlocked,
  inspect: (db) =>
    participate(
      db,
      transaction((tx) => ({
        scope: backupScope(tx),
        identity: transactionDatabase(tx).contentIdentity()
      }))
    )
};
