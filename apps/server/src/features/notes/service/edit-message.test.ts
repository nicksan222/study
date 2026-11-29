/** @file Exercises versioned messages and generation requests over HTTP RPC. */

import { test } from '@study/testing';

test.server.stable(
  'native message RPC persists and reads a versioned message',
  async ({ rpc, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const project = await rpc.call('projects.createProject', { name: 'RPC' });

    const note = await rpc.call('notes.createNote', {
      project: project.id,
      title: 'RPC'
    });
    const untitled = await rpc.call('notes.createUntitledNote', {
      project: project.id
    });

    assert.ok(untitled.title === 'New note');
    assert.ok(untitled.titleSource === 'provisional');
    await expect(rpc.call('notes.requestTitle', { noteId: untitled.id })).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    const rewriteTarget = await rpc.call('notes.postMessage', {
      noteId: untitled.id,
      text: 'Study ATP'
    });
    const titleRequest = await rpc.call('notes.requestTitle', {
      noteId: untitled.id
    });

    assert.ok(titleRequest.requestId);
    const rewrite = await rpc.call('notes.rewriteMessage', {
      messageId: rewriteTarget.id,
      origin: 'improve'
    });

    assert.strictEqual(rewrite.messageId, rewriteTarget.id);
    await expect(rpc.call('notes.reanswer', { messageId: rewriteTarget.id })).rejects.toMatchObject(
      { kind: 'invalid_input' }
    );
    await expect(rpc.call('notes.requestTitle', { noteId: note.id })).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    const message = await rpc.call('notes.postMessage', {
      noteId: note.id,
      text: 'hello'
    });
    const request = await rpc.call('notes.requestReply', { noteId: note.id });

    assert.ok(request.requestId);
    await expect(rpc.call('notes.requestReply', { noteId: note.id })).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    const edited = await rpc.call('notes.editMessage', {
      messageId: message.id,
      text: 'edited'
    });

    expect(
      (await rpc.call('notes.message', { id: message.id })).versions.map((v) => v.text)
    ).toStrictEqual(['hello', 'edited']);
    assert.strictEqual(
      (await rpc.call('notes.thread', { noteId: note.id, limit: 2 })).items[0]?.activeVersionId,
      edited.activeVersionId
    );
    assert.strictEqual(await rpc.call('notes.deleteMessage', { id: message.id }), true);
    await expect(rpc.call('notes.message', { id: message.id })).rejects.toMatchObject({
      kind: 'not_found'
    });
  }
);
