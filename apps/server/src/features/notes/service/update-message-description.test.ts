/** @file Checks message metadata validation and optimistic concurrency. */

import { eq, messages, note_deletions } from '@study/db';
import { test } from '@study/testing';

import { Notes } from './index.ts';

test.server.stable(
  'native description RPC persists optional metadata with optimistic concurrency',
  async ({ rpc, server, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const note = await rpc.call('notes.createNote', { title: 'Descriptions' });
    const message = await rpc.call('notes.postMessage', {
      noteId: note.id,
      text: '# Linear algebra',
      requestReply: false
    });
    const input = {
      messageId: message.id,
      description: '  Eigenvalues and vectors  ',
      expectedDescription: null
    };
    const saved = await rpc.call('notes.updateMessageDescription', input);

    assert.ok(message.description === null);
    assert.ok(saved.description === 'Eigenvalues and vectors');
    expect(saved.versions).toStrictEqual(message.versions);
    assert.strictEqual(saved.activeVersionId, message.activeVersionId);
    assert.strictEqual(
      (await rpc.call('notes.message', { id: message.id })).description,
      saved.description
    );
    assert.strictEqual(
      (await rpc.call('notes.thread', { noteId: note.id, limit: 10 })).items[0]?.description,
      saved.description
    );
    assert.strictEqual(
      (await rpc.call('notes.updateMessageDescription', input)).description,
      saved.description
    );
    await expect(
      rpc.call('notes.updateMessageDescription', {
        ...input,
        description: 'Stale overwrite'
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    const cleared = await rpc.call('notes.updateMessageDescription', {
      messageId: message.id,
      description: '  ',
      expectedDescription: saved.description ?? null
    });

    assert.ok(cleared.description === null);
    assert.ok((await rpc.call('notes.message', { id: message.id })).description === null);
    await expect(
      server.runPromise(
        Notes.use((notes) =>
          notes.updateMessageDescription({
            messageId: message.id,
            description: 'x'.repeat(241),
            expectedDescription: null
          })
        )
      )
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    rpc.app.store.db.orm
      .update(messages)
      .set({ role: 'assistant' })
      .where(eq(messages.id, message.id))
      .run();
    await expect(rpc.call('notes.updateMessageDescription', input)).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    rpc.app.store.db.orm
      .update(messages)
      .set({ role: 'user' })
      .where(eq(messages.id, message.id))
      .run();
    rpc.app.store.db.orm
      .insert(note_deletions)
      .values({
        note_id: note.id,
        operation_id: 'description-deletion',
        status: 'pending',
        attempt: 1,
        created_at: 1n
      })
      .run();
    await expect(rpc.call('notes.updateMessageDescription', input)).rejects.toMatchObject({
      kind: 'invalid_input'
    });
  }
);
