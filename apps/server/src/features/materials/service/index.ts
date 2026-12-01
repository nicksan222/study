/** @file Composes materials application operations behind the feature boundary. */

import type * as input from '@study/contracts';
import type { ContentInput } from '@study/contracts';
import { atomic, defineService } from '@study/server';
import type { Transaction } from '@study/server';

import { MaterialBackupStore } from '#server/features/materials/store/backup';
import { MaterialGenerationStore, MaterialsStore } from '#server/features/materials/store/index';

import { assertContentCitation, assertContentInputs, readContentInput } from './content-inputs.ts';
import {
  deletionDependencies,
  deletionParticipantsLayer,
  materialDeletionOperations
} from './deletion.ts';
import { materialExportOperations } from './export.ts';
import { generationDependencies, materialGenerationOperations } from './generation-requests.ts';
import { assertGenerationActive } from './generation.ts';
import { materialHistoryOperations } from './history.ts';
import { materialLibraryOperations } from './library.ts';
import { writtenExamOperations } from './written-exam.ts';

export const Materials = defineService(
  'study/Materials',
  { ...deletionDependencies, ...generationDependencies },
  (waiting) => ({
    ...materialDeletionOperations(waiting),
    ...materialHistoryOperations(waiting),
    contentInput: atomic((tx, input: ContentInput) => readContentInput(tx, input)),
    ...materialGenerationOperations(waiting),
    ...writtenExamOperations(waiting),
    ...materialExportOperations(),
    ...materialLibraryOperations()
  }),
  {
    attachInTransaction: (tx: Transaction, value: typeof input.attachInputSchema.Type) =>
      tx.store(MaterialsStore).attach(value),
    closeGenerationScopeInTransaction: (
      tx: Transaction,
      value: { scopeId: string; projectId: input.ProjectId }
    ) => tx.store(MaterialGenerationStore).closeScope(value),
    validateContentInputsInTransaction: assertContentInputs,
    validateBackup: (tx: Transaction) => {
      for (const version of tx.store(MaterialBackupStore).backupValidation(undefined)) {
        for (const input of version.inputs) readContentInput(tx, input, undefined, true);

        for (const citation of version.citations) assertContentCitation(tx, citation, true);
      }
    },
    readGeneration,
    deletionParticipantsLayer
  }
);

/** Read the owned generation request within a cross-feature transaction. */

function readGeneration(tx: Transaction, value: { requestId: string; verifyOnly?: boolean }) {
  const request = tx.store(MaterialGenerationStore).materialGeneration(value);

  if (!value.verifyOnly && request.resultVersionId === null) assertGenerationActive(tx, request.id);

  return request;
}
