/** @file Verifies durable note operations over HTTP against isolated SQLite. */

import { materialSearchInputSchema } from '@study/contracts';
import { sql } from '@study/db';
import { test } from '@study/testing';
import { Schema } from 'effect';

test.server.stable(
  'a reply requested over RPC reaches the durable sign-in wait',
  { timeout: 10000 },
  async ({ rpc, waitFor, expect }) => {
    await rpc.app.workers.start();
    const { call } = rpc;
    const note = await call('notes.createNote', { title: 'Chat' });

    await call('notes.postMessage', { noteId: note.id, text: 'Explain ATP' });
    const request = await call('notes.requestReply', { noteId: note.id });

    await waitFor(() => {
      const waits = rpc.app.store.db.orm.all(
        sql`SELECT w.execution_id FROM workflow_configuration_waits w JOIN workflow_executions e ON e.execution_id=w.execution_id WHERE e.workflow_tag='conversation-reply/v1'`
      );

      expect(waits).toHaveLength(1);
    });

    const message = await call('notes.message', { id: request.messageId });

    expect(message.versions.find((version) => version.id === request.versionId)?.status).toBe(
      'pending'
    );
    expect((await call('notes.thread', { noteId: note.id, limit: 10 })).items).toHaveLength(2);
  }
);

test.server.stable(
  'a title requested over RPC reaches the durable sign-in wait',
  { timeout: 10000 },
  async ({ rpc, waitFor, expect }) => {
    await rpc.app.workers.start();
    const { call } = rpc;
    const project = await call('projects.createProject', { name: 'Note' });
    const note = await call('notes.createUntitledNote', { project: project.id });

    await call('notes.postMessage', { noteId: note.id, text: 'Study photosynthesis' });
    await call('notes.requestTitle', { noteId: note.id });

    await waitFor(() => {
      const waits = rpc.app.store.db.orm.all(
        sql`SELECT w.execution_id FROM workflow_configuration_waits w JOIN workflow_executions e ON e.execution_id=w.execution_id WHERE e.workflow_tag='conversation-title/v1'`
      );

      expect(waits).toHaveLength(1);
    });
  }
);

test.server.stable(
  'atomic Ask returns its note and exact request over native HTTP RPC after process reopen',
  async ({ rpc: { call, reopen }, expect }) => {
    const note = await call('notes.createNote', { title: 'Atomic Ask' });
    const input = {
      noteId: note.id,
      intentKey: 'native-ask',
      expectedSelectionRevision: 0n,
      text: 'Exact note'
    };
    const result = await call('notes.ask', input);
    const userMessage = await call('notes.message', { id: result.userMessageId });

    expect(userMessage.activeVersionId).toBe(result.userVersionId);
    expect(await call('notes.ask', input)).toStrictEqual(result);

    await reopen();

    expect(await call('notes.ask', input)).toStrictEqual(result);
    expect(
      await call('notes.replyVersion', {
        noteId: note.id,
        messageId: result.messageId,
        versionId: result.versionId
      })
    ).toStrictEqual({ state: 'available', requestId: result.requestId });
    expect((await call('notes.thread', { noteId: note.id, limit: 10 })).items).toHaveLength(2);
  }
);

test.server.stable(
  'native Material search binds bounded canonical targets without mixing catalog kinds',
  async ({ rpc: { call }, expect }) => {
    const project = await call('projects.createProject', { name: 'NativeSearchToken' });
    const material = await call('materials.create', {
      title: 'NativeSearchToken',
      content: { kind: 'flashcards', cards: [{ front: 'Question', back: 'Answer' }] },
      publish: true
    });
    const input = Schema.decodeUnknownSync(materialSearchInputSchema)({
      query: '  NativeSearchToken  ',
      limit: 1
    });
    const found = await call('system.materialSearch', input);

    expect(found.hits).toHaveLength(1);
    expect(found.hits[0]).toMatchObject({
      kind: 'material',
      target: {
        type: 'material',
        materialId: material.id,
        versionId: material.version.id,
        materialKind: 'flashcards'
      }
    });
    expect(
      await call('system.materialSearch', {
        query: 'NativeSearchToken',
        limit: 1,
        project: project.id
      })
    ).toStrictEqual({ hits: [] });
  }
);

test.server.stable(
  'plain note edits survive closing and reopening native HTTP RPC',
  async ({ rpc: { call, reopen }, expect }) => {
    const title = 'River garden field notebook';
    const text =
      'River garden field notebook\n\nFirst observation corrected.\n\nMiddle observation corrected.\n\nLast observation corrected.';
    const note = await call('notes.createNote', { title });
    let message = await call('notes.postMessage', {
      noteId: note.id,
      text: 'Original observation',
      requestReply: false
    });

    for (const revision of [
      'First observation corrected.',
      'First observation corrected.\n\nMiddle observation corrected.',
      text
    ]) {
      message = await call('notes.editMessage', {
        messageId: message.id,
        expectedActiveVersionId: message.activeVersionId ?? undefined,
        text: revision
      });
    }

    await reopen();

    const thread = await call('notes.thread', { noteId: note.id, limit: 100 });
    const restored = thread.items[0]!;

    expect(thread.items).toHaveLength(1);
    expect(restored).toMatchObject({
      id: message.id,
      role: 'user',
      activeVersionId: message.activeVersionId
    });
    expect(restored.versions.find((version) => version.id === restored.activeVersionId)?.text).toBe(
      text
    );
    expect((await call('notes.notes', { limit: 100 })).items.map((item) => item.id)).toEqual([
      note.id
    ]);
  }
);
