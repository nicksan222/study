/** @file Updates a message description with optimistic concurrency. */

import type { updateMessageDescriptionInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MessageStore } from '#server/features/notes/store/message';

import { resolveMessageCitations } from './citations.ts';

export function updateMessageDescription(input: typeof updateMessageDescriptionInputSchema.Type) {
  return transaction((tx) =>
    resolveMessageCitations(tx, tx.store(MessageStore).updateMessageDescription(input))
  );
}
