/** @file Runs the project operation addNote. */

import type { projectNoteInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { ProjectsStore } from '#server/features/projects/store/index';

export function addNote(input: typeof projectNoteInputSchema.Type) {
  return transaction((tx) => tx.store(ProjectsStore).addNote(input));
}
