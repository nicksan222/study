/** @file Runs the project operation createProject. */

import type { createProjectInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { ProjectsStore } from '#server/features/projects/store/index';

import { projectName } from './project-name.ts';

export function createProject(input: typeof createProjectInputSchema.Type) {
  return transaction((tx) =>
    tx.store(ProjectsStore).createProject({ name: projectName(input.name) })
  );
}
