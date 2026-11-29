/** @file Runs the project operation setIcon. */

import type { setProjectIconInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { ProjectsStore } from '#server/features/projects/store/index';

export function setProjectIcon(input: typeof setProjectIconInputSchema.Type) {
  return transaction((tx) => tx.store(ProjectsStore).setIcon(input));
}
