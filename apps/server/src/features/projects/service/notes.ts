/** @file Adds notes to projects and removes them. */

import type { ProjectNoteInput } from '@study/contracts';
import { StudyError } from '@study/contracts';

import type { ProjectsStore } from '#server/features/projects/store/index';

function assertMembers(store: ProjectsStore, { projectId, noteId }: ProjectNoteInput) {
  store.get(projectId);

  if (!store.noteExists(noteId)) throw new StudyError('not_found', 'Note not found');
}

export const addNote = (store: ProjectsStore, input: ProjectNoteInput) => {
  assertMembers(store, input);
  store.link(input);
};

export const removeNote = (store: ProjectsStore, input: ProjectNoteInput) => {
  assertMembers(store, input);
  store.unlink(input);
};
