/** @file Reads one project or a page of projects. */

import type { ProjectIdInput, ProjectPageInput } from '@study/contracts';
import { Option } from 'effect';

import type { ProjectsStore } from '#server/features/projects/store/index';

export const project = (store: ProjectsStore, { id }: ProjectIdInput) => store.get(id);

export const findProject = (store: ProjectsStore, { id }: ProjectIdInput) =>
  Option.fromNullishOr(store.find(id));

export const projects = (store: ProjectsStore, input: ProjectPageInput) => store.page(input);
