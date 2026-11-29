/** @file Verifies that HTTP capture retains the exact notebook and thread boundaries. */

import { note_run_contexts } from '@study/db';
import { transaction } from '@study/server';
import { test } from '@study/testing';

import { SourceStore } from '#server/features/sources/store/index';
import { deletionDocument } from '#testing/material-deletion';

test.server.stable(
  'native capture rejects foreign or deleted boundaries and preserves exact bounded replay',
  async ({ rpc, server, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const note = await rpc.call('notes.createNote', { title: 'Bounded' });
    const other = await rpc.call('notes.createNote', { title: 'Other' });
    const first = await rpc.call('notes.postMessage', {
      noteId: note.id,
      text: 'First'
    });
    const deleted = await rpc.call('notes.postMessage', {
      noteId: note.id,
      text: 'Deleted'
    });

    await rpc.call('notes.deleteMessage', { id: deleted.id });
    const foreign = await rpc.call('notes.postMessage', {
      noteId: other.id,
      text: 'Foreign'
    });
    const source = await rpc.call('sources.createSource', {
      name: 'thread.txt',
      projectId: null,
      bytes: new TextEncoder().encode('Attachment')
    });
    const processing = await rpc.call('sources.sourceProcessing', { id: source.id });

    await server.run(
      transaction((tx) =>
        tx.store(SourceStore).publishSourceDocument({
          id: source.id,
          expectedRevision: 1,
          requestId: processing.requestId!,
          document: deletionDocument('Attachment')
        })
      )
    );
    const root = await rpc.call('notes.postMessage', {
      noteId: note.id,
      text: 'Root',
      sourceIds: [source.id]
    });
    const siblingRoot = await rpc.call('notes.postMessage', {
      noteId: note.id,
      text: 'Sibling',
      sourceIds: [source.id]
    });
    const threadRoot = root.parts[0]!.id;
    const sibling = await rpc.call('notes.postMessage', {
      noteId: note.id,
      threadRoot: siblingRoot.parts[0]!.id,
      text: 'Sibling child'
    });
    const child = await rpc.call('notes.postMessage', {
      noteId: note.id,
      threadRoot,
      text: 'Child'
    });
    const intent = {
      noteId: note.id,
      intentKey: 'exact-boundary',
      throughMessageId: first.id,
      instruction: '',
      preferences: {}
    };

    for (const [index, scope] of [
      { throughMessageId: deleted.id },
      { throughMessageId: foreign.id },
      { throughMessageId: child.id },
      { threadRoot, throughMessageId: sibling.id },
      { threadRoot, throughMessageId: siblingRoot.id }
    ].entries()) {
      await expect(
        rpc.call('notes.captureNoteContext', {
          ...intent,
          ...scope,
          intentKey: 'invalid-' + index
        })
      ).rejects.toMatchObject({ kind: 'invalid_input' });
    }

    assert.strictEqual(rpc.app.store.db.orm.select().from(note_run_contexts).all().length, 0);
    const captured = await rpc.call('notes.captureNoteContext', intent);

    expect(captured.messages.map((message) => message.messageId)).toStrictEqual([first.id]);
    const rootOnly = await rpc.call('notes.captureNoteContext', {
      ...intent,
      intentKey: 'root-only',
      threadRoot,
      throughMessageId: root.id
    });

    expect(rootOnly.messages.map((message) => message.messageId)).toStrictEqual([root.id]);
    const threaded = await rpc.call('notes.captureNoteContext', {
      ...intent,
      intentKey: 'threaded',
      threadRoot,
      throughMessageId: child.id
    });

    expect(threaded.messages.map((message) => message.messageId)).toStrictEqual([
      root.id,
      child.id
    ]);
    await rpc.call('notes.editMessage', {
      messageId: first.id,
      text: 'Changed afterwards'
    });
    await rpc.call('notes.postMessage', { noteId: note.id, text: 'Later' });
    expect(await rpc.call('notes.captureNoteContext', intent)).toStrictEqual(captured);

    for (let index = 0; index < 3; index++)
      await rpc.call('notes.postMessage', {
        noteId: note.id,
        threadRoot,
        text: String(index).repeat(80000)
      });

    await expect(
      rpc.call('notes.captureNoteContext', {
        noteId: note.id,
        threadRoot,
        intentKey: 'oversized-thread',
        instruction: '',
        preferences: {}
      })
    ).rejects.toMatchObject({ kind: 'not_enough' });
  }
);
