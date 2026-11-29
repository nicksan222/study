/** @file Reads the latest retained Assistant conversation summary. */

import type { NoteId } from '@study/contracts';
import { useStore } from '@study/server';
import { Effect } from 'effect';

import { AssistantStateStore } from '#server/features/notes/store/assistant-state';

export const loadAssistantMemory = Effect.gen(function* () {
  const states = yield* useStore(AssistantStateStore);

  return (noteId: NoteId) =>
    states.assistantState(noteId).pipe(Effect.map((state) => state.memory));
});
