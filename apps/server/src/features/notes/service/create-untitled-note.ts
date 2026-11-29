/** @file Creates or reuses a draft and saves its initial content. */

import { StudyError } from '@study/contracts';
import type { createUntitledNoteInputSchema, NoteId, WorkspacePreferences } from '@study/contracts';
import { text } from '@study/localization';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';

import { saveDraft } from '#server/features/notes/store/drafts';
import { readLanguage, readWorkspacePreferences } from '#server/features/settings/index';

import { scheduleAutomaticTitle } from './generation-events.ts';
import { postMessageInTransaction } from './post-message.ts';
import { scheduleAutomaticConversion } from './request-targets.ts';
import { saveBodyInTransaction } from './save-body.ts';

type Input = typeof createUntitledNoteInputSchema.Type;

type InitialMessage = NonNullable<Input['initialMessage']>;

export function createUntitledNote(input: Input) {
  return transaction((tx) => {
    const language = readLanguage(tx);
    const preferences = readWorkspacePreferences(tx);
    const note = saveDraft(tx, input.project, text(language, 'NewNote'));
    const initial = input.initialMessage;

    if (!initial) return note;

    saveInitialContent(tx, note.id, initial, preferences);

    if (preferences.autoTitleNotes) scheduleAutomaticTitle(tx, note.id);

    return note;
  });
}

function saveInitialContent(
  tx: Transaction,
  noteId: NoteId,
  initial: InitialMessage,
  preferences: WorkspacePreferences
) {
  if (initial.notebookBody) {
    saveInitialBody(tx, noteId, initial);

    return;
  }

  const message = postMessageInTransaction(tx, {
    noteId,
    text: initial.text,
    sourceIds: initial.sourceIds,
    requestReply: false
  });

  if (preferences.textConversionMode === 'automatic')
    scheduleAutomaticConversion(tx, message, preferences.textConversionStrategy);
}

function saveInitialBody(tx: Transaction, noteId: NoteId, { text, sourceIds }: InitialMessage) {
  if (!text.trim() || sourceIds?.length)
    throw new StudyError('invalid_input', 'An initial notebook body requires text only');

  saveBodyInTransaction(tx, { noteId, text, expectedVersionId: null });
}
