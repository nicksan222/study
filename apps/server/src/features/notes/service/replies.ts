/** @file Owns replies within this feature. */

import type {
  publishReplyInputSchema,
  replyRequestSchema,
  replyVersionInputSchema
} from '@study/contracts';
import { StudyError } from '@study/contracts';
import { publicationAtomic, atomic, storeOperation } from '@study/server';
import type { Transaction } from '@study/server';
import { Option } from 'effect';

import { NoteContextStore } from '#server/features/notes/store/context';
import { NoteDeletionStore } from '#server/features/notes/store/deletion';
import { MessageVersionCitationsStore } from '#server/features/notes/store/message-citations';
import { QuestionStore } from '#server/features/notes/store/questions';
import { ReplyStore } from '#server/features/notes/store/reply-operations';
import { ReplyReadinessStore } from '#server/features/notes/store/reply-readiness';
import { ReplyVersionStore } from '#server/features/notes/store/reply-versions';
import { Settings } from '#server/features/settings/index';

import { resolveVersionCitations } from './citations.ts';
import { assertCapturedTarget, readCapturedContext } from './context.ts';
import { scheduleAutomaticTitle } from './generation-events.ts';

export const noteReplyOperations = {
  replySnapshot: atomic((tx, input: { requestId: string }) => {
    tx.store(QuestionStore).assertQuestionAnswer(input);
    const snapshot = tx.store(ReplyStore).replySnapshot(input);

    if (snapshot.context) {
      tx.store(NoteContextStore).noteContext(input);

      for (const target of snapshot.context.inputs) assertCapturedTarget(tx, target);
    }

    return snapshot;
  }),
  inspectReplySnapshot: storeOperation(ReplyStore, 'retainedReplySnapshot'),
  replyReadiness: storeOperation(ReplyReadinessStore, 'replyReadiness'),
  replyWakes: storeOperation(ReplyReadinessStore, 'replyWakes'),
  sealReplyAttachments: publicationAtomic((tx, input: { requestId: string }) => {
    return tx.store(ReplyStore).sealReplyAttachments(input);
  }),
  failConversion: publicationAtomic((tx, input: typeof replyRequestSchema.Type) =>
    tx.store(ReplyStore).failConversion(input)
  ),
  abandonReply: publicationAtomic((tx, input: typeof replyRequestSchema.Type) => {
    return tx.store(ReplyStore).abandonReply(input);
  }),
  publishReply: publicationAtomic((tx, input: typeof publishReplyInputSchema.Type) => {
    const preferences = Settings.workspacePreferencesInTransaction(tx);
    const language = Settings.appLanguage(tx);

    const context = tx.store(NoteContextStore).findNoteContext({ requestId: input.requestId });

    if (Option.isSome(context))
      for (const target of context.value.inputs) assertCapturedTarget(tx, target);

    tx.store(QuestionStore).assertQuestionAnswer(input);
    const versionId = tx.store(ReplyStore).publishReply({ ...input, language });

    if (preferences.autoTitleNotes) {
      const reply = tx.store(ReplyStore).findReplyRequest({ requestId: input.requestId });

      if (Option.isSome(reply)) scheduleAutomaticTitle(tx, reply.value.noteId);
    }

    return versionId;
  }),
  messageVersionCitations: atomic((tx, input: typeof replyVersionInputSchema.Type) => {
    if (Option.isSome(tx.store(NoteDeletionStore).findNoteDeletion(input.noteId)))
      throw new StudyError('not_found', 'Note is unavailable');

    const value = tx.store(MessageVersionCitationsStore).messageVersionCitations(input);

    return { ...value, citations: resolveVersionCitations(tx, value.citations) };
  }),
  replyVersion: atomic((tx, input: typeof replyVersionInputSchema.Type) => {
    const provenance = tx.store(ReplyVersionStore).replyVersion(input);

    if (provenance.state !== 'available' || capturedContextAvailable(tx, provenance.requestId))
      return provenance;

    return { state: 'unavailable' as const, requestId: provenance.requestId };
  })
};

/** A captured context that was deleted or no longer matches its note makes its result unavailable. */
function capturedContextAvailable(tx: Transaction, requestId: string) {
  try {
    readCapturedContext(tx, requestId);

    return true;
  } catch (error) {
    if (
      error instanceof StudyError &&
      (error.kind === 'not_found' || error.kind === 'invalid_input')
    )
      return false;

    throw error;
  }
}
