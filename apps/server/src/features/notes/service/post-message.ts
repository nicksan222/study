/** @file Saves a notebook message and schedules any automatic follow-up work. */

import type { postMessageInputSchema } from '@study/contracts';
import { mentionLabel } from '@study/localization';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';

import { MessageStore } from '#server/features/notes/store/message';
import { ReplyStore } from '#server/features/notes/store/reply-operations';
import { readWorkspacePreferences } from '#server/features/settings/index';
import { attachInTransaction } from '#server/features/sources/index';

import { captureContext } from './context.ts';
import { scheduleAutomaticTitle } from './generation-events.ts';
import { retainExplicitQuestionAnswer, scheduleQuestion } from './questions.ts';
import { scheduleAutomaticConversion } from './request-targets.ts';
import { scheduleSectionTitle } from './section-titles.ts';

/** Recognizes whole assistant mention tokens without matching identifier suffixes. */
function mentionsAssistant(text: string) {
  return [...text.matchAll(/(?:^|\s)(@[\p{L}\p{M}\p{N}_]+)/gu)].some(
    (match) => match[1]!.toLowerCase() === mentionLabel('assistant')
  );
}

/** Source membership is independent of the raw message that introduced it. */
export function postMessageInTransaction(
  tx: Transaction,
  input: typeof postMessageInputSchema.Type
) {
  const message = tx.store(MessageStore).postMessage(input);

  scheduleQuestion(tx, message);
  scheduleSectionTitle(tx, message);

  for (const sourceId of input.sourceIds ?? [])
    attachInTransaction(tx, { noteId: input.noteId, sourceId });

  return message;
}

export function postMessage(input: typeof postMessageInputSchema.Type) {
  return transaction((tx) => {
    const preferences = readWorkspacePreferences(tx);
    const message = postMessageInTransaction(tx, input);

    const mentioned = mentionsAssistant(input.text);

    if (input.requestReply ?? mentioned) {
      const requestId = crypto.randomUUID();

      tx.store(ReplyStore).prepareReply({
        noteId: input.noteId,
        threadRoot: input.threadRoot
      });

      const context = captureContext(
        tx,
        {
          noteId: input.noteId,
          threadRoot: input.threadRoot,
          intentKey: requestId,
          instruction: '',
          preferences: {}
        },
        requestId
      );

      const result = tx.store(ReplyStore).requestReply({
        noteId: input.noteId,
        threadRoot: input.threadRoot,
        requestId,
        context
      });

      retainExplicitQuestionAnswer(tx, message, result);
      tx.emit({
        type: 'NoteGenerationRequested',
        eventId: crypto.randomUUID(),
        causationId: null,
        correlationId: requestId,
        inputVersion: 1,
        depth: 0,
        ...result,
        operation: 'reply'
      });
    }

    if (preferences.textConversionMode === 'automatic')
      scheduleAutomaticConversion(tx, message, preferences.textConversionStrategy);

    if (preferences.autoTitleNotes) scheduleAutomaticTitle(tx, input.noteId);

    return tx.store(MessageStore).message(message.id);
  });
}
