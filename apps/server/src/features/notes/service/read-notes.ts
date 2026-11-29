/** @file Reads individual notes and paginates the note list. */

import type { notePageInputSchema } from '@study/contracts';
import { useStore } from '@study/server';
import { Effect } from 'effect';

import { NoteStore } from '#server/features/notes/store/index';

export function* readNoteOperations() {
  const store = yield* useStore(NoteStore);

  const notes = Effect.fnUntraced(function* (input: typeof notePageInputSchema.Type) {
    const items = yield* store.notes(input);
    const last = items.at(-1);

    if (!last || items.length !== input.limit) return { items, next: null };

    const cursor = { updatedAt: last.updatedAt, id: last.id };
    const more = yield* store.notes({ project: input.project, limit: 1, before: cursor });

    return { items, next: more.length ? cursor : null };
  });

  return { count: store.count, note: store.note, findNote: store.findNote, notes };
}
