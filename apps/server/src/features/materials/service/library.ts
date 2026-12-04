/** @file Owns library within this feature. */

import type * as input from '@study/contracts';
import { atomic } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

import { assertContentCitation, assertContentInputs } from './content-inputs.ts';
import { published } from './publication.ts';

export function materialLibraryOperations() {
  return {
    material: atomic((tx, value: typeof input.materialInputSchema.Type) =>
      tx.store(MaterialsStore).material(value)
    ),
    materials: atomic((tx, value: typeof input.materialsInputSchema.Type) =>
      tx.store(MaterialsStore).materials(value)
    ),
    count: atomic((tx, value: typeof input.materialCountInputSchema.Type) =>
      tx.store(MaterialsStore).count(value)
    ),
    materialVersion: atomic((tx, value: typeof input.materialVersionInputSchema.Type) =>
      tx.store(MaterialsStore).materialVersion(value)
    ),
    materialVersions: atomic((tx, value: typeof input.materialVersionsInputSchema.Type) =>
      tx.store(MaterialsStore).materialVersions(value)
    ),
    citations: atomic((tx, value: typeof input.citationsInputSchema.Type) =>
      tx.store(MaterialsStore).citations(value)
    ),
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
    archive: atomic((tx, value: typeof input.materialInputSchema.Type) =>
      tx.store(MaterialsStore).archive(value)
    ),
    unarchive: atomic((tx, value: typeof input.materialInputSchema.Type) =>
      tx.store(MaterialsStore).unarchive(value)
    ),
    publishVersion: atomic((tx, value: typeof input.publishVersionInputSchema.Type) => {
      const pending = tx.store(MaterialsStore).materialVersion({ id: value.id });

      assertContentInputs(tx, pending.inputs);
      const result = tx.store(MaterialsStore).publishVersion(value);

      published(tx, result);

      return result;
    }),
    setCitations: atomic((tx, value: typeof input.setCitationsInputSchema.Type) => {
      for (const citation of value.citations) assertContentCitation(tx, citation);

      return tx.store(MaterialsStore).setCitations(value);
    })
  };
}
