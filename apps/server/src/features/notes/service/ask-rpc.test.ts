/** @file Verifies that HTTP Ask retries return the same durable receipt. */

import { test } from '@study/testing';

test.server.stable(
  'Ask rejects a stale selection and replays a committed intent over HTTP RPC',
  async ({ rpc, expect }) => {
    const note = await rpc.call('notes.createNote', { title: 'Ask' });
    const ask = {
      noteId: note.id,
      intentKey: 'ask-http',
      expectedSelectionRevision: 0n,
      text: 'Why does ice float?'
    };

    await expect(
      rpc.call('notes.ask', { ...ask, expectedSelectionRevision: 1n })
    ).rejects.toMatchObject({ kind: 'invalid_input' });

    const [first, second] = await Promise.all([
      rpc.call('notes.ask', ask),
      rpc.call('notes.ask', ask)
    ]);

    expect(second).toEqual(first);
    expect((await rpc.call('notes.message', { id: first.userMessageId })).activeVersionId).toBe(
      first.userVersionId
    );
  }
);
