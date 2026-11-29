/** @file Composes notes application operations behind the feature boundary. */

import { defineService, useStore } from '@study/server';

import { NoteModeStore } from '#server/features/notes/store/assistant';
import { NoteSummaryStore } from '#server/features/notes/store/sidebar-summary';

import { noteArchiveOperations } from './archive-operations.ts';
import { noteBodyOperations } from './body.ts';
import { noteContextOperations } from './context.ts';
import { createNote } from './create-note.ts';
import { createUntitledNote } from './create-untitled-note.ts';
import { noteDeletionOperations } from './deletion.ts';
import { ensureNote, notebookNote } from './ensure-note.ts';
import { mergeNotes } from './merge.ts';
import { noteMessageOperations } from './messages.ts';
import { noteWork } from './note-work.ts';
import { notePageProposalOperations } from './page-proposals.ts';
import { noteQuestionOperations } from './questions.ts';
import { readNoteOperations } from './read-notes.ts';
import { noteReplyOperations } from './replies.ts';
import { noteRequestOperations } from './requests.ts';
import { noteSectionTitleOperations } from './section-titles.ts';
import { captureStudyEvidence } from './study-evidence.ts';
import { studyNotesOperations } from './study-notes.ts';
import { noteTitleOperations } from './titles.ts';

export const Notes = defineService('study/Notes', function* () {
  const modes = yield* useStore(NoteModeStore);
  const summaries = yield* useStore(NoteSummaryStore);

  return {
    captureStudyEvidence,
    createNote,
    createUntitledNote,
    ensureNote,
    mergeNotes,
    notebookNote,
    noteMode: modes.noteMode,
    noteSummaries: summaries.noteSummary,
    noteWork,
    ...noteBodyOperations(),
    ...studyNotesOperations,
    ...noteQuestionOperations(),
    ...notePageProposalOperations(),
    ...noteArchiveOperations(),
    ...(yield* noteContextOperations()),
    ...(yield* noteTitleOperations()),
    ...(yield* noteReplyOperations()),
    ...(yield* noteRequestOperations()),
    ...noteMessageOperations(),
    ...noteSectionTitleOperations(),
    ...(yield* readNoteOperations()),
    ...noteDeletionOperations()
  };
});
