/** @file Checks isolation of attachment thread messages over HTTP RPC. */

import { sources } from '@study/db';
import { test } from '@study/testing';

test.server.stable(
  'native RPC keeps attachment thread messages isolated',
  async ({ rpc, expect }) => {
    const project = await rpc.call('projects.createProject', { name: 'RPC threads' });
    const source = rpc.app.store.db.orm
      .insert(sources)
      .values({
        project_id: project.id,
        origin: 'attachment',
        kind: 'text',
        mime: 'text/plain',
        name: 'a.txt',
        size_bytes: 1n,
        sha256: Buffer.alloc(32),
        created_at: 1n
      })
      .returning()
      .get();

    const note = await rpc.call('notes.createNote', {
      project: project.id,
      title: 'Thread'
    });
    const root = await rpc.call('notes.postMessage', {
      noteId: note.id,
      text: 'root',
      sourceIds: [source.id]
    });
    const part = root.parts[0]!.id;
    const child = await rpc.call('notes.postMessage', {
      noteId: note.id,
      threadRoot: part,
      text: 'child'
    });

    expect(
      (await rpc.call('notes.thread', { noteId: note.id, limit: 10 })).items.map((m) => m.id)
    ).toStrictEqual([root.id]);
    expect(
      (
        await rpc.call('notes.thread', {
          noteId: note.id,
          threadRoot: part,
          limit: 10
        })
      ).items.map((m) => m.id)
    ).toStrictEqual([child.id]);
  }
);
