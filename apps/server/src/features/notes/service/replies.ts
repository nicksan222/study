/** @file Owns replies within this feature. */

import type {
  SourceId,
  publishReplyInputSchema,
  replyRequestSchema,
  replyVersionInputSchema
} from '@study/contracts';
import { StudyError } from '@study/contracts';
import { publicationAtomic, atomic } from '@study/server';
import type { Transaction } from '@study/server';

import { ConversationStore, NoteStore } from '#server/features/notes/store/index';
import { Settings } from '#server/features/settings/index';

import { resolveVersionCitations } from './citations.ts';
import { assertCapturedTarget, readCapturedContext } from './context.ts';
import { scheduleAutomaticTitle } from './generation-events.ts';

export const noteReplyOperations = {
  replySnapshot: atomic((tx, input: { requestId: string }) => {
    tx.store(ConversationStore).assertQuestionAnswer(input);
    const snapshot = tx.store(ConversationStore).replySnapshot(input);

    if (snapshot.context) {
      tx.store(NoteStore).noteContext(input);

      for (const target of snapshot.context.inputs) assertCapturedTarget(tx, target);
    }

    return snapshot;
  }),
  inspectReplySnapshot: atomic((tx, input: { requestId: string }) =>
    tx.store(ConversationStore).retainedReplySnapshot(input)
  ),
  replyReadiness: atomic((tx, input: { requestId: string }) =>
    tx.store(ConversationStore).replyReadiness(input)
  ),
  replyWakes: atomic((tx, input: { sourceId: SourceId; after?: string; limit: number }) =>
    tx.store(ConversationStore).replyWakes(input)
  ),
  sealReplyAttachments: publicationAtomic((tx, input: { requestId: string }) => {
    return tx.store(ConversationStore).sealReplyAttachments(input);
  }),
  failConversion: publicationAtomic((tx, input: typeof replyRequestSchema.Type) =>
    tx.store(ConversationStore).failConversion(input)
  ),
  abandonReply: publicationAtomic((tx, input: typeof replyRequestSchema.Type) => {
    return tx.store(ConversationStore).abandonReply(input);
  }),
  publishReply: publicationAtomic((tx, input: typeof publishReplyInputSchema.Type) => {
    const preferences = Settings.workspacePreferencesInTransaction(tx);
    const language = Settings.appLanguage(tx);

    const context = tx.store(NoteStore).findNoteContext({ requestId: input.requestId });

    if (context !== undefined)
      for (const target of context.inputs) assertCapturedTarget(tx, target);

    tx.store(ConversationStore).assertQuestionAnswer(input);
    const versionId = tx.store(ConversationStore).publishReply({ ...input, language });

    if (preferences.autoTitleNotes) {
      const reply = tx.store(ConversationStore).findReplyRequest({ requestId: input.requestId });

      if (reply !== undefined) scheduleAutomaticTitle(tx, reply.noteId);
    }

    return versionId;
  }),
  messageVersionCitations: atomic((tx, input: typeof replyVersionInputSchema.Type) => {
    if (tx.store(NoteStore).findNoteDeletion(input.noteId) !== undefined)
      throw new StudyError('not_found', 'Note is unavailable');

    const value = tx.store(ConversationStore).messageVersionCitations(input);

    return { ...value, citations: resolveVersionCitations(tx, value.citations) };
  }),
  replyVersion: atomic((tx, input: typeof replyVersionInputSchema.Type) => {
    const provenance = tx.store(ConversationStore).replyVersion(input);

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
