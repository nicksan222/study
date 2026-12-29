import { notebookBodyCaptureKey } from '@study/server/api';
import type { NoteId } from '@study/server/api';
import { eq } from '@study/server/testing/seed';
import type { DbTransaction } from '@study/server/testing/seed';
import { messages, message_versions } from '@study/server/testing/seed';

import type { Exchange } from '../types.ts';

const secondsPerExchange = 120;

const secondsToAnswer = 30;

type MessageFixture = Pick<
  typeof messages.$inferInsert,
  'note_id' | 'role' | 'reply_to' | 'capture_key' | 'created_at'
> & { readonly text: string };

function createMessage(db: DbTransaction, { text, ...fixture }: MessageFixture) {
  const message = db.insert(messages).values(fixture).returning().get();
  const version = db
    .insert(message_versions)
    .values({
      message_id: message.id,
      number: 1n,
      origin: fixture.role === 'user' ? 'typed' : 'answer',
      status: 'complete',
      text,
      created_at: message.created_at
    })
    .returning()
    .get();

  db.update(messages)
    .set({ active_version_id: version.id })
    .where(eq(messages.id, message.id))
    .run();

  return message;
}

export function createBody(db: DbTransaction, noteId: NoteId, text: string, time: bigint) {
  createMessage(db, {
    note_id: noteId,
    role: 'user',
    capture_key: notebookBodyCaptureKey,
    created_at: time,
    text
  });
}

/** When the last answer arrives, for a conversation that starts at `time`. */
export const exchangesEnd = (exchanges: readonly Exchange[], time: bigint) =>
  time + BigInt(Math.max(0, exchanges.length - 1) * secondsPerExchange + secondsToAnswer);

export function createMessages(
  db: DbTransaction,
  noteId: NoteId,
  exchanges: readonly Exchange[],
  time: bigint
) {
  for (const [index, [prompt, response]] of exchanges.entries()) {
    const askedAt = time + BigInt(index * secondsPerExchange);
    const question = createMessage(db, {
      note_id: noteId,
      role: 'user',
      created_at: askedAt,
      text: prompt
    });

    createMessage(db, {
      note_id: noteId,
      role: 'assistant',
      reply_to: question.id,
      created_at: askedAt + BigInt(secondsToAnswer),
      text: response
    });
  }
}
