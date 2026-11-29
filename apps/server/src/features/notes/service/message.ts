/** @file Looks up a message and resolves its citation availability. */

import type { MessageId } from '@study/contracts';
import { transaction } from '@study/server';

import { MessageStore } from '#server/features/notes/store/message';

import { resolveMessageCitations } from './citations.ts';

export function message(id: MessageId) {
  return transaction((tx) => resolveMessageCitations(tx, tx.store(MessageStore).message(id)));
}
