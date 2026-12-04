/** @file Owns generation events within this feature. */

import type { NoteId, replyRequestSchema, titleSnapshotSchema } from '@study/contracts';
import type { Transaction } from '@study/server';

import { NoteStore } from '#server/features/notes/store/index';

/** Captures at most one automatic title request per provisional note revision. */
export function scheduleAutomaticTitle(tx: Transaction, noteId: NoteId) {
  const snapshot = tx
    .store(NoteStore)
    .captureAutomaticTitle({ noteId, requestId: crypto.randomUUID() });

  if (snapshot !== undefined) emitTitleRequest(tx, snapshot);
}

/** Captures the note's current title input and requests a new title for it. */
export function requestTitleInTransaction(tx: Transaction, noteId: NoteId) {
  const requestId = crypto.randomUUID();

  emitTitleRequest(tx, tx.store(NoteStore).captureTitle({ noteId, requestId }));

  return requestId;
}

function emitTitleRequest(tx: Transaction, snapshot: typeof titleSnapshotSchema.Type) {
  tx.emit({
    type: 'NoteTitleRequested',
    eventId: crypto.randomUUID(),
    causationId: null,
    correlationId: snapshot.requestId,
    inputVersion: 1,
    depth: 0,
    ...snapshot
  });
}

export function emitReplyRequest(
  tx: Transaction,
  result: typeof replyRequestSchema.Type,
  operation: 'reply' | 'rewrite'
) {
  tx.emit({
    type: 'NoteGenerationRequested',
    eventId: crypto.randomUUID(),
    causationId: null,
    correlationId: result.requestId,
    inputVersion: 1,
    depth: 0,
    ...result,
    operation
  });
}
