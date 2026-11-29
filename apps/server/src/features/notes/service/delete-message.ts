/** @file Removes a message and its owned state. */

import type { MessageId } from '@study/contracts';
import { transaction } from '@study/server';

import { MessageStore } from '#server/features/notes/store/message';

export function deleteMessage(id: MessageId) {
  return transaction((tx) => tx.store(MessageStore).deleteMessage(id));
}
