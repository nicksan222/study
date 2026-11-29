/** @file Runs the project operation renameProject. */

import type { renameProjectInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { ProjectsStore } from '#server/features/projects/store/index';

import { projectName } from './project-name.ts';

export function renameProject(input: typeof renameProjectInputSchema.Type) {
  return transaction((tx) =>
    tx.store(ProjectsStore).renameProject({ ...input, name: projectName(input.name) })
  );
}
