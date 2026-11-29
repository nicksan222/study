/** @file Runs the project operation removeNote. */

import type { projectNoteInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { ProjectsStore } from '#server/features/projects/store/index';

export function removeNote(input: typeof projectNoteInputSchema.Type) {
  return transaction((tx) => tx.store(ProjectsStore).removeNote(input));
}
