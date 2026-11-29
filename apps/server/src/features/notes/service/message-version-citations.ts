/** @file Resolves citations for a retained message version. */

import type { replyVersionInputSchema } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';
import { Option } from 'effect';

import { NoteDeletionStore } from '#server/features/notes/store/deletion';
import { MessageVersionCitationsStore } from '#server/features/notes/store/message-citations';

import { resolveVersionCitations } from './citations.ts';

export function messageVersionCitations(input: typeof replyVersionInputSchema.Type) {
  return transaction((tx) => {
    if (Option.isSome(tx.store(NoteDeletionStore).findNoteDeletion(input.noteId)))
      throw new StudyError('not_found', 'Note is unavailable');

    const value = tx.store(MessageVersionCitationsStore).messageVersionCitations(input);

    return { ...value, citations: resolveVersionCitations(tx, value.citations) };
  });
}
