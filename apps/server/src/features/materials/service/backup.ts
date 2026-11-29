/** @file Validates saved material inputs and citations in the caller's backup transaction. */

import type { Transaction } from '@study/server';

import { MaterialBackupStore } from '#server/features/materials/store/backup';

import { assertContentCitation, readContentInput } from './content-inputs.ts';

export function validateBackup(tx: Transaction) {
  for (const version of tx.store(MaterialBackupStore).backupValidation(undefined)) {
    for (const input of version.inputs) readContentInput(tx, input, undefined, true);

    for (const citation of version.citations) assertContentCitation(tx, citation, true);
  }
}
