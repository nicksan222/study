/** @file Creates projects, or reuses one with the same name. */

import type { CreateProjectInput } from '@study/contracts';

import type { ProjectsStore } from '#server/features/projects/store/index';

import { nameOf } from './rules.ts';

export const createProject = (store: ProjectsStore, { name }: CreateProjectInput) =>
  store.insert(nameOf(name));

/** The earliest project with this trimmed name, created when there is none. */
export const ensureProject = (store: ProjectsStore, input: CreateProjectInput) => {
  const name = nameOf(input.name);

  return store.findByName(name) ?? store.insert(name);
};
