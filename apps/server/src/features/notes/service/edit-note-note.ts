/** @file Edits an exact user text message within its owning notebook. */

import type { NoteId, editMessageInputSchema } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';

import { MessageStore } from '#server/features/notes/store/message';

import { requireAvailableNote } from './availability.ts';
import { resolveMessageCitations } from './citations.ts';
import { scheduleQuestion } from './questions.ts';
import { scheduleSectionTitle } from './section-titles.ts';

export function editNoteNote(noteId: NoteId, input: typeof editMessageInputSchema.Type) {
  return transaction((tx) => {
    requireAvailableNote(tx, noteId);
    const note = tx.store(MessageStore).message(input.messageId);

    if (
      note.noteId !== noteId ||
      note.role !== 'user' ||
      note.parts.length ||
      input.expectedActiveVersionId === undefined
    )
      throw new StudyError('not_found', 'Editable text note is not in this note');

    const edited = tx.store(MessageStore).editMessage(input);

    scheduleQuestion(tx, edited);
    scheduleSectionTitle(tx, edited);

    return resolveMessageCitations(tx, edited);
  });
}
