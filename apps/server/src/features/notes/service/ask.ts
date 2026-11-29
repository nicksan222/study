/** @file Saves an Ask message and captures the exact input for its reply. */

import type { NoteId, askInputSchema, runSelectionContextSchema } from '@study/contracts';
import { NoteMode, StudyError } from '@study/contracts';
import { transaction, impactToken } from '@study/server';
import type { Transaction } from '@study/server';
import { Option } from 'effect';

import { NoteModeStore } from '#server/features/notes/store/assistant';
import { NoteContextIntentStore } from '#server/features/notes/store/context-intents';
import { MessageStore } from '#server/features/notes/store/message';
import { ReplyStore } from '#server/features/notes/store/reply-operations';
import { ReplyRequestStore } from '#server/features/notes/store/reply-requests';
import { ReplyVersionStore } from '#server/features/notes/store/reply-versions';
import { NoteSelectionStore } from '#server/features/notes/store/selection';
import { readWorkspacePreferences } from '#server/features/settings/index';

import { assertCapturedTarget, captureContext } from './context.ts';
import { emitReplyRequest } from './generation-events.ts';
import { postMessageInTransaction } from './post-message.ts';
import { questionAnswerRetryable, retainExplicitQuestionAnswer } from './questions.ts';
import { scheduleAutomaticConversion } from './request-targets.ts';

function normalizeAsk(input: typeof askInputSchema.Type) {
  return {
    noteId: input.noteId,
    threadRoot: input.threadRoot ?? null,
    intentKey: input.intentKey,
    expectedSelectionRevision: input.expectedSelectionRevision,
    text: input.text.trim(),
    sourceIds: input.sourceIds ?? [],
    instruction: input.instruction ?? '',
    preferences: {
      language: input.preferences?.language,
      detail: input.preferences?.detail
    }
  };
}

function retireAssistantReplies(tx: Transaction, noteId: NoteId) {
  for (const message of tx.store(MessageStore).messages({ noteId, limit: 100 })) {
    if (message.role !== 'assistant' || !message.activeVersionId) continue;

    const provenance = tx
      .store(ReplyVersionStore)
      .replyVersion({ noteId, messageId: message.id, versionId: message.activeVersionId });

    if (provenance.state !== 'available') continue;

    const receipt = {
      noteId,
      messageId: message.id,
      versionId: message.activeVersionId,
      requestId: provenance.requestId
    };

    if (questionAnswerRetryable(tx, receipt)) tx.store(ReplyStore).abandonReply(receipt);
  }
}

function askUserTarget(
  context: Pick<typeof runSelectionContextSchema.Type, 'messages' | 'throughMessageId'>
) {
  return context.messages.find((message) => message.messageId === context.throughMessageId);
}

export function ask(input: typeof askInputSchema.Type) {
  return transaction((tx) => {
    const preferences = readWorkspacePreferences(tx);
    const normalized = normalizeAsk(input);
    const askDigest = impactToken(normalized);
    const intent = {
      noteId: input.noteId,
      threadRoot: input.threadRoot,
      intentKey: input.intentKey,
      instruction: normalized.instruction,
      preferences: normalized.preferences,
      askDigest
    };
    const existing = tx.store(NoteContextIntentStore).findNoteContextIntent(intent);

    if (Option.isSome(existing)) {
      const context = existing.value;
      const previous = tx
        .store(ReplyRequestStore)
        .findReplyRequest({ requestId: context.requestId });
      const note = askUserTarget(context);

      if (Option.isNone(previous) || !note || note.role !== 'user')
        throw new StudyError('not_found', 'Captured Ask is unavailable');

      for (const target of context.inputs) assertCapturedTarget(tx, target);

      return {
        ...previous.value,
        userMessageId: note.messageId,
        userVersionId: note.versionId
      };
    }

    const selection = tx.store(NoteSelectionStore).noteSelection({ noteId: input.noteId });

    if (selection.revision !== input.expectedSelectionRevision)
      throw new StudyError('invalid_input', 'Note selection changed');

    if (tx.store(NoteModeStore).noteMode(input.noteId) === NoteMode.Assistant)
      retireAssistantReplies(tx, input.noteId);

    tx.store(ReplyStore).prepareReply(input);
    const note = postMessageInTransaction(tx, input);
    const context = captureContext(
      tx,
      { ...intent, throughMessageId: note.id },
      crypto.randomUUID(),
      true
    );
    const result = tx
      .store(ReplyStore)
      .requestReply({ ...input, requestId: context.requestId, context });

    emitReplyRequest(tx, result, 'reply');

    retainExplicitQuestionAnswer(tx, note, result);

    if (preferences.textConversionMode === 'automatic')
      scheduleAutomaticConversion(tx, note, preferences.textConversionStrategy);

    return { ...result, userMessageId: note.id, userVersionId: note.activeVersionId! };
  });
}
