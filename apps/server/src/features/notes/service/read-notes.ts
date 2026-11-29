/** @file Paginates notes using their update time and ID. */

import type { Note, notePageInputSchema, StudyError } from '@study/contracts';
import { Effect } from 'effect';

type Input = typeof notePageInputSchema.Type;

export function paginateNotes(read: (input: Input) => Effect.Effect<readonly Note[], StudyError>) {
  return Effect.fnUntraced(function* (input: Input) {
    const items = yield* read(input);
    const last = items.at(-1);

    if (!last || items.length !== input.limit) return { items, next: null };

    const cursor = { updatedAt: last.updatedAt, id: last.id };
    const more = yield* read({ project: input.project, limit: 1, before: cursor });

    return { items, next: more.length ? cursor : null };
  });
}
