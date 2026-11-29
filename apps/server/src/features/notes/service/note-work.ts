/** @file Lists workflow executions associated with a note. */

import type { noteWorkInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { NoteWorkStore } from '#server/features/notes/store/work';
import { executionInTransaction } from '#server/features/workflows/index';

import { requireAvailableNote } from './availability.ts';

export function noteWork(input: typeof noteWorkInputSchema.Type) {
  return transaction((tx) => {
    requireAvailableNote(tx, input.noteId);

    const store = tx.store(NoteWorkStore);
    const rows = store.noteWorkItems(input);
    const items = rows.map(({ executionId, createdAtMs: _, ...item }) => ({
      ...item,
      execution: executionInTransaction(tx, executionId)
    }));
    const last = items.at(-1)?.execution;

    if (!last || rows.length !== input.limit) return { items, next: null };

    const cursor = { id: last.id, createdAtMs: last.createdAtMs };
    const more = store.noteWorkItems({ ...input, before: cursor, limit: 1 });

    return { items, next: more.length ? cursor : null };
  });
}
