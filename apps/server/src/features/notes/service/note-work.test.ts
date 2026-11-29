/** @file Verifies workflow discovery and cancellation state over native HTTP RPC. */

import { eq, workflow_executions } from '@study/db';
import { test } from '@study/testing';

test.server.stable(
  'note work RPC scopes active executions, paginates, and preserves canonical cancellation state',
  async ({ rpc, server, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const db = server.store.db.orm;

    const note = await rpc.call('notes.createNote', { title: 'Study' });
    const other = await rpc.call('notes.createNote', { title: 'Other' });
    const source = await rpc.call('sources.createSource', {
      name: 'lecture.txt',
      bytes: new TextEncoder().encode('Lecture notes'),
      projectId: null
    });

    await rpc.call('notes.postMessage', {
      noteId: note.id,
      text: 'Question',
      requestReply: false
    });
    await rpc.call('notes.postMessage', {
      noteId: other.id,
      text: 'Other question',
      requestReply: false
    });
    const processing = await rpc.call('sources.sourceProcessing', { id: source.id });
    const capture = await rpc.call('notes.captureNoteContext', {
      noteId: note.id,
      intentKey: 'work-test',
      instruction: 'Organize notes',
      preferences: {}
    });
    const transform = await rpc.call('pages.requestTransform', {
      contextRequestId: capture.requestId,
      title: 'Study guide',
      operations: ['clarity']
    });

    await rpc.call('notes.postMessage', {
      noteId: note.id,
      text: '',
      sourceIds: [source.id],
      requestReply: false
    });
    const reply = await rpc.call('notes.requestReply', { noteId: note.id });
    const foreignReply = await rpc.call('notes.requestReply', { noteId: other.id });

    for (const [id, correlationId, createdAt] of [
      ['reply-work', reply.requestId, 20n],
      ['z-attachment-work', processing.requestId, 20n],
      ['transform-work', transform.id, 30n],
      ['foreign-work', foreignReply.requestId, 40n]
    ] as const)
      db.insert(workflow_executions)
        .values({
          execution_id: id,
          workflow_tag: 'test',
          version: 1,
          payload: JSON.stringify({ event: { correlationId } }),
          status: 'running',
          created_at: createdAt,
          updated_at: createdAt
        })
        .run();

    const first = await rpc.call('notes.noteWork', {
      noteId: note.id,
      limit: 2
    });

    expect(first.items.map((item) => item.kind)).toStrictEqual(['transform', 'attachment']);
    expect(first.items.map((item) => item.title)).toStrictEqual(['Study guide', 'lecture.txt']);
    assert.ok(first.items.every((item) => item.execution.canCancel));
    assert.ok(first.next);
    const second = await rpc.call('notes.noteWork', {
      noteId: note.id,
      limit: 2,
      before: first.next
    });

    expect(second.items.map((item) => item.execution.id)).toStrictEqual(['reply-work']);
    assert.strictEqual(second.next, null);
    db.update(workflow_executions)
      .set({ cancellation_mode: 'safe', status: 'cancelling' })
      .where(eq(workflow_executions.execution_id, 'reply-work'))
      .run();
    const cancelling = await rpc.call('notes.noteWork', { noteId: note.id, limit: 100 });

    assert.strictEqual(
      cancelling.items.find((item) => item.kind === 'reply')?.execution.status,
      'cancelling'
    );
    assert.strictEqual(
      cancelling.items.find((item) => item.kind === 'reply')?.execution.canCancel,
      false
    );
    db.update(workflow_executions)
      .set({ status: 'cancelled', result: null })
      .where(eq(workflow_executions.execution_id, 'reply-work'))
      .run();
    assert.strictEqual(
      (await rpc.call('notes.noteWork', { noteId: note.id, limit: 100 })).items.length,
      2
    );
    expect(
      (await rpc.call('notes.noteWork', { noteId: other.id, limit: 100 })).items.map(
        (item) => item.execution.id
      )
    ).toStrictEqual(['foreign-work']);
    await rpc.call('notes.deleteNote', { id: note.id });
    await expect(rpc.call('notes.noteWork', { noteId: note.id, limit: 100 })).rejects.toMatchObject(
      { kind: 'not_found' }
    );
  }
);
