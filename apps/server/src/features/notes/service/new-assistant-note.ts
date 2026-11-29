/** @file Creates an Assistant chat idempotently per start key. */

import type { assistantChatStartSchema } from '@study/contracts';
import { NoteMode } from '@study/contracts';
import { text } from '@study/localization';
import { transaction } from '@study/server';
import { Option } from 'effect';

import { AssistantChatStartStore } from '#server/features/notes/store/assistant-state';
import { NoteStore } from '#server/features/notes/store/index';

export function newAssistantNote(input: typeof assistantChatStartSchema.Type) {
  return transaction((tx) => {
    const prior = tx.store(AssistantChatStartStore).findAssistantChatStart(input);

    if (Option.isSome(prior)) return tx.store(NoteStore).note(prior.value);

    const note = tx.store(NoteStore).createNote({
      title: text('english', 'Assistant'),
      titleSource: 'user',
      mode: NoteMode.Assistant
    });

    tx.store(AssistantChatStartStore).retain({ ...input, noteId: note.id });

    return note;
  });
}
