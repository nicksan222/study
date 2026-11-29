/** @file Finds or creates the default Assistant chat. */

import { StudyError } from '@study/contracts';
import type { assistantNoteInputSchema } from '@study/contracts';
import { NoteMode } from '@study/contracts';
import { text } from '@study/localization';
import { transaction } from '@study/server';
import { Option } from 'effect';

import { AssistantNoteStore, NoteModeStore } from '#server/features/notes/store/assistant';
import { NoteStore } from '#server/features/notes/store/index';

export function assistantNote(input: typeof assistantNoteInputSchema.Type = {}) {
  return transaction((tx) => {
    if (input.id !== undefined) {
      if (tx.store(NoteModeStore).noteMode(input.id) !== NoteMode.Assistant)
        throw new StudyError('invalid_input', 'Assistant chat required');

      return tx.store(NoteStore).note(input.id);
    }

    const existing = tx.store(AssistantNoteStore).findAssistantNote();

    return Option.isSome(existing)
      ? tx.store(NoteStore).note(existing.value)
      : tx.store(NoteStore).createNote({
          title: text('english', 'Assistant'),
          titleSource: 'user',
          mode: NoteMode.Assistant
        });
  });
}
