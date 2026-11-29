/** @file Checks capture keys and document format preservation over HTTP RPC. */

import { test } from '@study/testing';

test.server.stable(
  'native message RPC preserves explicit document format independently of capture keys',
  async ({ rpc, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const note = await rpc.call('notes.createNote', { title: 'Formats' });
    const quick = await rpc.call('notes.postMessage', {
      noteId: note.id,
      text: 'Quick capture',
      requestReply: false,
      captureKey: 'quick-text-capture'
    });
    const documentInput = {
      noteId: note.id,
      text: '# Document',
      requestReply: false,
      captureKey: 'document-capture',
      format: 'document' as const
    };
    const document = await rpc.call('notes.postMessage', documentInput);

    assert.ok(quick.format === 'text');
    assert.ok(document.format === 'document');
    assert.ok((await rpc.call('notes.message', { id: document.id })).format === 'document');
    assert.strictEqual((await rpc.call('notes.postMessage', documentInput)).id, document.id);
    await expect(
      rpc.call('notes.postMessage', {
        ...documentInput,
        format: 'text'
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    const edited = await rpc.call('notes.editMessage', {
      messageId: document.id,
      text: '# Revised'
    });

    assert.ok(edited.format === 'document');
    expect(
      (
        await rpc.call('notes.thread', {
          noteId: note.id,
          limit: 10
        })
      ).items.map((item) => item.format)
    ).toStrictEqual(['text', 'document']);
  }
);
