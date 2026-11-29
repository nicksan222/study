/** @file Finds or creates the private Assistant chat for a notebook. */

import { StudyError } from '@study/contracts';
import type { NoteId } from '@study/contracts';
import { NoteMode } from '@study/contracts';
import { text } from '@study/localization';
import { transaction } from '@study/server';
import { Option } from 'effect';

import { NoteAssistantStore, NoteModeStore } from '#server/features/notes/store/assistant';
import { NoteStore } from '#server/features/notes/store/index';

export function noteAssistant({ noteId }: { noteId: NoteId }) {
  return transaction((tx) => {
    if (tx.store(NoteModeStore).noteMode(noteId) !== NoteMode.Notebook)
      throw new StudyError('invalid_input', 'Notebook note required');

    const existing = tx.store(NoteAssistantStore).findNoteAssistant(noteId);

    if (Option.isSome(existing)) return tx.store(NoteStore).note(existing.value);

    const chat = tx.store(NoteStore).createNote({
      title: text('english', 'Assistant'),
      titleSource: 'user',
      mode: NoteMode.Assistant
    });

    tx.store(NoteAssistantStore).bind({ noteId, chatId: chat.id });

    return chat;
  });
}
