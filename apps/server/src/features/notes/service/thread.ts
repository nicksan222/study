/** @file Lists a page of messages in one notebook thread. */

import type { threadInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MessageStore } from '#server/features/notes/store/message';

import { resolveMessageCitations } from './citations.ts';
import { scheduleSectionTitle } from './section-titles.ts';

export function thread(input: typeof threadInputSchema.Type) {
  return transaction((tx) => {
    const messages = tx.store(MessageStore);

    const items = messages.messages(input);

    for (const message of items) scheduleSectionTitle(tx, message);

    const first = items[0];

    const more =
      first && items.length === input.limit
        ? messages.messages({
            noteId: input.noteId,
            threadRoot: input.threadRoot,
            limit: 1,
            before: first.id
          })
        : [];

    return {
      items: items.map((message) => resolveMessageCitations(tx, message)),
      next: more.length && first ? first.id : null
    };
  });
}
