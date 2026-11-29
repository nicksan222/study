/** @file Updates material titles, descriptions and archive state. */

import type * as input from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

export const materialMetadataOperations = {
  archive: (value: typeof input.archiveInputSchema.Type) =>
    transaction((tx) => tx.store(MaterialsStore).archive(value)),
  unarchive: (value: typeof input.unarchiveInputSchema.Type) =>
    transaction((tx) => tx.store(MaterialsStore).unarchive(value)),
  updateDescription: (value: typeof input.updateDescriptionInputSchema.Type) =>
    transaction((tx) => tx.store(MaterialsStore).updateDescription(value)),
  rename: (value: typeof input.renameInputSchema.Type) =>
    transaction((tx) => tx.store(MaterialsStore).rename(value))
};
