/** @file Runs the project operation deleteProject. */

import type { projectIdInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { ProjectsStore } from '#server/features/projects/store/index';

export function deleteProject(input: typeof projectIdInputSchema.Type) {
  return transaction((tx) => tx.store(ProjectsStore).deleteProject(input));
}
