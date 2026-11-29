/** @file Creates materials and updates version drafts against their captured inputs. */

import type * as input from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

import { assertContentInputs } from './content-inputs.ts';
import { published } from './publication.ts';

export const materialDraftOperations = {
  create: (value: typeof input.createInputSchema.Type) =>
    transaction((tx) => {
      assertContentInputs(tx, value.inputs ?? [], value.projectId);
      const result = tx.store(MaterialsStore).create(value);

      published(tx, result.version);

      return result;
    }),
  createVersion: (value: typeof input.createVersionInputSchema.Type) =>
    transaction((tx) => {
      assertContentInputs(tx, value.inputs ?? []);
      const result = tx.store(MaterialsStore).createVersion(value);

      published(tx, result);

      return result;
    }),
  deleteDraft: (value: typeof input.deleteDraftInputSchema.Type) =>
    transaction((tx) => tx.store(MaterialsStore).deleteDraft(value)),
  replaceDraft: (value: typeof input.replaceDraftInputSchema.Type) =>
    transaction((tx) => {
      assertContentInputs(tx, value.inputs ?? []);

      return tx.store(MaterialsStore).replaceDraft(value);
    })
};
