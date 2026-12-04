/** @file Reads and writes a notebook body as selected versions of one authored message. */

import { notebookBodyCaptureKey, StudyError } from '@study/contracts';
import type {
  MessageId,
  VersionId,
  noteBodyInputSchema,
  noteBodySchema,
  saveNoteBodyInputSchema
} from '@study/contracts';
import { desc, eq, message_versions, messages } from '@study/db';
import { unixSeconds } from '@study/server';
import type { StoreResources } from '@study/server';

import { makeHistory } from './history.ts';
import { makeHelpers } from './message-rows.ts';
import { makePersistence } from './persistence.ts';

type NoteBody = typeof noteBodySchema.Type;

/** Notebook body row access over one transaction. */
export function makeBodyRows(resources: StoreResources) {
  const { db, timestampClock } = resources;
  const { notebookBody, notebookBodyFallback } = makeHistory(resources);
  const { insertSelectedVersion } = makePersistence(resources);
  const { touch } = makeHelpers(resources);

  function appendBodyVersion(
    messageId: MessageId,
    text: string,
    basedOn: VersionId | null,
    createdAt: bigint
  ) {
    const latest = db.orm
      .select({ number: message_versions.number })
      .from(message_versions)
      .where(eq(message_versions.message_id, messageId))
      .orderBy(desc(message_versions.number))
      .limit(1)
      .get();

    return insertSelectedVersion({
      message_id: messageId,
      number: (latest?.number ?? 0n) + 1n,
      origin: basedOn === null ? 'typed' : 'edited',
      status: 'complete',
      text,
      based_on: basedOn,
      created_at: createdAt
    });
  }

  return {
    noteBody({ noteId }: typeof noteBodyInputSchema.Type): NoteBody {
      const current = notebookBody(noteId);

      return current
        ? { text: current.text, versionId: current.versionId }
        : { text: notebookBodyFallback(noteId), versionId: null };
    },

    /** Appends a body version when the caller saw the latest one. */
    saveNoteBody({
      noteId,
      text,
      expectedVersionId
    }: typeof saveNoteBodyInputSchema.Type): NoteBody {
      const current = notebookBody(noteId);

      if (current?.text === text) return { text, versionId: current.versionId };

      const basedOn = current?.versionId ?? null;

      if (basedOn !== expectedVersionId)
        throw new StudyError('invalid_input', 'Notebook body version changed');

      const createdAt = unixSeconds(timestampClock);
      const messageId =
        current?.messageId ??
        db.orm
          .insert(messages)
          .values({
            note_id: noteId,
            role: 'user',
            capture_key: notebookBodyCaptureKey,
            created_at: createdAt
          })
          .returning({ id: messages.id })
          .get().id;
      const version = appendBodyVersion(messageId, text, basedOn, createdAt);

      touch(noteId);

      return { text, versionId: version.id };
    }
  };
}
