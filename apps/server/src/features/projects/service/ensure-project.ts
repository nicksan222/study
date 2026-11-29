/** @file Runs the project operation ensureProject. */

import type { createProjectInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { ProjectsStore } from '#server/features/projects/store/index';

import { projectName } from './project-name.ts';

export function ensureProject(input: typeof createProjectInputSchema.Type) {
  return transaction((tx) =>
    tx.store(ProjectsStore).ensureProject({ name: projectName(input.name) })
  );
}
