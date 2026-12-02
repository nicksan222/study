/** @file Owns library within this feature. */

import type * as input from '@study/contracts';
import { atomic, storeOperation } from '@study/server';

import {
  MaterialCitationsStore,
  MaterialVersionsStore,
  MaterialsStore
} from '#server/features/materials/store/index';

import { assertContentCitation, assertContentInputs } from './content-inputs.ts';
import { published } from './publication.ts';

export function materialLibraryOperations() {
  return {
    material: storeOperation(MaterialsStore, 'material'),
    findMaterial: storeOperation(MaterialsStore, 'findMaterial'),
    materials: storeOperation(MaterialsStore, 'materials'),
    count: storeOperation(MaterialsStore, 'count'),
    materialVersion: storeOperation(MaterialVersionsStore, 'materialVersion'),
    findMaterialVersion: storeOperation(MaterialVersionsStore, 'findMaterialVersion'),
    materialVersions: storeOperation(MaterialVersionsStore, 'materialVersions'),
    citations: storeOperation(MaterialCitationsStore, 'citations'),
    create: atomic((tx, value: typeof input.createInputSchema.Type) => {
      assertContentInputs(tx, value.inputs ?? [], value.projectId);
      const result = tx.store(MaterialsStore).create(value);

      published(tx, result.version);

      return result;
    }),
    createVersion: atomic((tx, value: typeof input.createVersionInputSchema.Type) => {
      assertContentInputs(tx, value.inputs ?? []);
      const result = tx.store(MaterialsStore).createVersion(value);

      published(tx, result);

      return result;
    }),
    archive: storeOperation(MaterialsStore, 'archive'),
    unarchive: storeOperation(MaterialsStore, 'unarchive'),
    updateDescription: storeOperation(MaterialsStore, 'updateDescription'),
    rename: storeOperation(MaterialsStore, 'rename'),
    deleteDraft: storeOperation(MaterialsStore, 'deleteDraft'),
    publishVersion: atomic((tx, value: typeof input.publishVersionInputSchema.Type) => {
      const pending = tx.store(MaterialVersionsStore).materialVersion({ id: value.id });

      assertContentInputs(tx, pending.inputs);
      const result = tx.store(MaterialsStore).publishVersion(value);

      published(tx, result);

      return result;
    }),
    replaceDraft: atomic((tx, value: typeof input.replaceDraftInputSchema.Type) => {
      assertContentInputs(tx, value.inputs ?? []);

      return tx.store(MaterialsStore).replaceDraft(value);
    }),
    setCitations: atomic((tx, value: typeof input.setCitationsInputSchema.Type) => {
      for (const citation of value.citations) assertContentCitation(tx, citation);

      return tx.store(MaterialsStore).setCitations(value);
    }),
    attach: storeOperation(MaterialsStore, 'attach'),
    detach: storeOperation(MaterialsStore, 'detach'),
    reorder: storeOperation(MaterialsStore, 'reorder')
  };
}
