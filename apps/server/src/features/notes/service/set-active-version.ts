/** @file Selects a message version and reclassifies changed content. */

import type { setActiveVersionInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MessageStore } from '#server/features/notes/store/message';

import { resolveMessageCitations } from './citations.ts';
import { scheduleQuestion } from './questions.ts';
import { scheduleSectionTitle } from './section-titles.ts';

export function setActiveVersion(input: typeof setActiveVersionInputSchema.Type) {
  return transaction((tx) => {
    const previous = tx.store(MessageStore).message(input.messageId).activeVersionId;
    const message = tx.store(MessageStore).setActiveVersion(input);

    if (previous !== message.activeVersionId) {
      scheduleQuestion(tx, message, true);
      scheduleSectionTitle(tx, message);
    }

    return resolveMessageCitations(tx, message);
  });
}
