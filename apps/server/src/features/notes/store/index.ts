/** @file Composes the note feature's row access into its stores. */

import { defineStore } from '@study/server';

import { makeArchiveRows } from './archive.ts';
import { makeAssistantStateRows } from './assistant-state.ts';
import { makeAssistantToolRows } from './assistant-tools.ts';
import { makeNoteModeRows } from './assistant.ts';
import { makeBackupRows } from './backup.ts';
import { makeBodyRows } from './body.ts';
import { makeContextRows } from './context.ts';
import { makeDeletionRows } from './deletion.ts';
import { makeMergeRows } from './merge.ts';
import { makeMessageCitationRows } from './message-citations.ts';
import { makeMessageRows } from './message.ts';
import { makeNoteRows } from './notes.ts';
import { makeQuestionRows } from './questions.ts';
import { makeRecordingRows } from './recording.ts';
import { makeReplyRows } from './reply-operations.ts';
import { makeReplyReadinessRows } from './reply-readiness.ts';
import { makeReplyVersionRows } from './reply-versions.ts';
import { makeSectionTitleRows } from './section-title.ts';
import { makeSelectionRows } from './selection.ts';
import { makeSummaryRows } from './sidebar-summary.ts';
import { makeTitleRows } from './title.ts';
import { makeWorkRows } from './work.ts';

/** Note records, titles, bodies, context, archive, deletion and merge row access. */
export const NoteStore = defineStore(
  'notes',
  makeNoteRows,
  makeTitleRows,
  makeSectionTitleRows,
  makeSelectionRows,
  makeBodyRows,
  makeArchiveRows,
  makeDeletionRows,
  makeMergeRows,
  makeBackupRows,
  makeRecordingRows,
  makeWorkRows,
  makeContextRows,
  makeSummaryRows
);

// Conversation store

/** Messages, replies, questions and Assistant chat state of notes. */
export const ConversationStore = defineStore(
  'notes',
  makeNoteModeRows,
  makeAssistantStateRows,
  makeAssistantToolRows,
  makeMessageRows,
  makeMessageCitationRows,
  makeQuestionRows,
  makeReplyRows,
  makeReplyVersionRows,
  makeReplyReadinessRows
);
