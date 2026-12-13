import type { ChatMessage } from '@study/server/api';

import type { Transaction } from '../../src/core/database/database.service.ts';
import { eq, message_versions, messages, notes } from '../../src/core/database/index.ts';

/** Creates one saved notebook section without scheduling any authoring work. */
export async function savedSection(
  tx: Transaction,
  text = 'How do cells divide?'
): Promise<ChatMessage> {
  const { id: noteId } = await tx.orm
    .insert(notes)
    .values({ title: 'Biology', title_source: 'user', created_at: 1n, updated_at: 1n })
    .returning({ id: notes.id })
    .get();
  const { id } = await tx.orm
    .insert(messages)
    .values({ note_id: noteId, role: 'user', created_at: 1n })
    .returning({ id: messages.id })
    .get();
  const { id: versionId } = await tx.orm
    .insert(message_versions)
    .values({
      message_id: id,
      number: 1n,
      origin: 'typed',
      status: 'complete',
      text,
      created_at: 1n
    })
    .returning({ id: message_versions.id })
    .get();

  await tx.orm
    .update(messages)
    .set({ active_version_id: versionId })
    .where(eq(messages.id, id))
    .run();

  return {
    id,
    noteId,
    role: 'user',
    threadRoot: null,
    replyTo: null,
    activeVersionId: versionId,
    recordingId: null,
    recordingMs: null,
    recordedIn: null,
    createdAt: 1n,
    versions: [
      {
        id: versionId,
        number: 1n,
        origin: 'typed',
        status: 'complete',
        text,
        basedOn: null,
        instruction: null,
        createdAt: 1n
      }
    ],
    parts: [],
    citations: []
  };
}
