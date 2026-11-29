/** @file Runs the project operation addMaterial. */

import type { projectMaterialInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { ProjectsStore } from '#server/features/projects/store/index';

export function addMaterial(input: typeof projectMaterialInputSchema.Type) {
  return transaction((tx) => tx.store(ProjectsStore).addMaterial(input));
}
