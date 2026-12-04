/** @file Renames, schedules, restyles and deletes projects. */

import type {
  ProjectIdInput,
  RenameProjectInput,
  SetExamInput,
  SetProjectIconInput
} from '@study/contracts';

import type { ProjectsStore } from '#server/features/projects/store/index';

import { nameOf } from './rules.ts';

export const renameProject = (store: ProjectsStore, { id, name }: RenameProjectInput) =>
  store.update(id, { name: nameOf(name) });

/** The database CHECK backs the contract's day format for in-process callers. */
export const setExam = (store: ProjectsStore, { id, examOn }: SetExamInput) =>
  store.update(id, { examOn });

export const setIcon = (store: ProjectsStore, { id, icon }: SetProjectIconInput) =>
  store.update(id, { icon });

/** Whether a project was removed; deleting a missing project is a no-op. */
export const deleteProject = (store: ProjectsStore, { id }: ProjectIdInput) => store.remove(id);
