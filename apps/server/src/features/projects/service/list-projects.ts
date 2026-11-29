/** @file Paginates the project catalog by identifier. */

import type { projectPageInputSchema } from '@study/contracts';
import { pageById } from '@study/server';
import type { useStore } from '@study/server';
import type { Effect } from 'effect';

import type { ProjectsStore } from '#server/features/projects/store/index';

type Reads = Effect.Success<ReturnType<typeof useStore<typeof ProjectsStore>>>;

export function listProjects(read: Reads['projects']) {
  return (input: typeof projectPageInputSchema.Type) => pageById(read, input);
}
