/** @file Composes materials application operations behind the feature boundary. */

import type { ContentInput } from '@study/contracts';
import { atomic, defineService, storeParticipants } from '@study/server';
import type { Transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

import { assertContentCitation, assertContentInputs, readContentInput } from './content-inputs.ts';
import {
  deletionDependencies,
  deletionParticipantsLayer,
  materialDeletionOperations
} from './deletion.ts';
import { materialExportOperations } from './export.ts';
import { generationDependencies, materialGenerationOperations } from './generation-requests.ts';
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
    ...storeParticipants(MaterialsStore, {
      attachInTransaction: 'attach',
      closeGenerationScopeInTransaction: 'closeGenerationScope'
    }),
    validateContentInputsInTransaction: assertContentInputs,
    validateBackup: (tx: Transaction) => {
      for (const version of tx.store(MaterialsStore).backupValidation()) {
        for (const input of version.inputs) readContentInput(tx, input, undefined, true);

        for (const citation of version.citations) assertContentCitation(tx, citation, true);
      }
    },
    deletionParticipantsLayer
  }
);
