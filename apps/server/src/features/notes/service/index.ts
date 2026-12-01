/** @file Composes notes application operations behind the feature boundary. */

import type { createNoteInputSchema } from '@study/contracts';
import { defineService } from '@study/server';
import type { Transaction } from '@study/server';

import { NoteBackupStore } from '#server/features/notes/store/backup';
import { NoteStore } from '#server/features/notes/store/index';

import { noteArchiveOperations } from './archive-operations.ts';
import { noteBodyOperations } from './body.ts';
import { noteContextOperations } from './context.ts';
import { noteDeletionOperations } from './deletion.ts';
import { noteLibraryOperations } from './library.ts';
import { mergeDependencies, mergeMaterialsLayer, noteMergeOperations } from './merge.ts';
import { noteMessageOperations, postMessage } from './messages.ts';
import { notePageProposalOperations } from './page-proposals.ts';
import { noteQuestionOperations } from './questions.ts';
import { noteReplyOperations } from './replies.ts';
import { noteRequestOperations } from './requests.ts';
import { noteSectionTitleOperations } from './section-titles.ts';
import { captureStudyEvidence, readStudyEvidence } from './study-evidence.ts';
import { studyNotesOperations } from './study-notes.ts';
import { noteTitleOperations } from './titles.ts';

export const Notes = defineService(
  'study/Notes',
  mergeDependencies,
  (waiting) => ({
    captureStudyEvidence,
    ...noteBodyOperations(),
    ...studyNotesOperations,
    ...noteQuestionOperations(waiting),
    ...notePageProposalOperations(),
    ...noteArchiveOperations(),
    ...noteContextOperations(),
    ...noteTitleOperations(),
    ...noteReplyOperations(),
    ...noteRequestOperations(waiting),
    ...noteMessageOperations(),
    ...noteSectionTitleOperations(),
    ...noteLibraryOperations(),
    ...noteMergeOperations(waiting),
    ...noteDeletionOperations()
  }),
  {
    createNoteInTransaction: (tx: Transaction, input: typeof createNoteInputSchema.Type) =>
      tx.store(NoteStore).createNote({ ...input, titleSource: 'user' }),
    mergeMaterialsLayer,
    postMessageInTransaction: postMessage,
    studyEvidenceInTransaction: readStudyEvidence,
    validateBackup: (tx: Transaction, requireRetired = false) =>
      tx.store(NoteBackupStore).backupNote(requireRetired)
  }
);
