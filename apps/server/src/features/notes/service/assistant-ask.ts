/** @file Asks in an Assistant chat and names a new conversation. */

import type { assistantAskInputSchema } from '@study/contracts';
import { text } from '@study/localization';
import { transaction } from '@study/server';
import { Effect } from 'effect';

import { NoteStore } from '#server/features/notes/store/index';

import { ask } from './ask.ts';
import { assistantNote } from './assistant-note.ts';

export const assistantAsk = Effect.fnUntraced(function* (
  input: typeof assistantAskInputSchema.Type
) {
  const note = yield* assistantNote({ id: input.noteId });

  const result = yield* ask({
    ...input,
    noteId: note.id,
    expectedSelectionRevision: 0n
  });

  if (note.title === text('english', 'Assistant'))
    yield* transaction((tx) =>
      tx.store(NoteStore).renameNote({
        id: note.id,
        title: [...input.text.trim()].slice(0, 80).join('')
      })
    );

  return result;
});
