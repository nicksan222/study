/** @file Saves an edited message and schedules classification for its new version. */

import type { editMessageInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MessageStore } from '#server/features/notes/store/message';

import { resolveMessageCitations } from './citations.ts';
import { scheduleQuestion } from './questions.ts';
import { scheduleSectionTitle } from './section-titles.ts';

export function editMessage(input: typeof editMessageInputSchema.Type) {
  return transaction((tx) => {
    const message = tx.store(MessageStore).editMessage(input);

    scheduleQuestion(tx, message);
    scheduleSectionTitle(tx, message);

    return resolveMessageCitations(tx, message);
  });
}
