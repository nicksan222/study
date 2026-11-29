/** @file Lists paginated Assistant chats. */

import type { assistantChatsInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { AssistantChatsStore } from '#server/features/notes/store/assistant-state';
import { NoteStore } from '#server/features/notes/store/index';

export function assistantChats(input: typeof assistantChatsInputSchema.Type) {
  return transaction((tx) => {
    const ids = tx.store(AssistantChatsStore).assistantChats(input);
    const last = ids.at(-1);
    const more =
      last !== undefined && ids.length === input.limit
        ? tx.store(AssistantChatsStore).assistantChats({ limit: 1, before: last })
        : [];

    return {
      items: ids.map((id) => tx.store(NoteStore).note(id)),
      next: more.length ? last! : null
    };
  });
}
