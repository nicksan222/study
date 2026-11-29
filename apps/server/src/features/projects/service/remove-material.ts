/** @file Runs the project operation removeMaterial. */

import type { projectMaterialInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { ProjectsStore } from '#server/features/projects/store/index';

export function removeMaterial(input: typeof projectMaterialInputSchema.Type) {
  return transaction((tx) => tx.store(ProjectsStore).removeMaterial(input));
}
