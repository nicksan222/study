/** @file Exercises note creation and draft reuse over native HTTP RPC with real SQLite. */

import { recordings } from '@study/db';
import { test } from '@study/testing';

test.server.stable(
  'new notes reuse one empty draft across concurrent requests and collections',
  async ({ rpc, expect }) => {
    const project = await rpc.call('projects.createProject', { name: 'Drafts' });
    const first = await rpc.call('notes.createUntitledNote', {});
    const repeated = await Promise.all(
      Array.from({ length: 8 }, () => rpc.call('notes.createUntitledNote', {}))
    );

    expect(repeated.every((note) => note.id === first.id)).toBe(true);
    const scoped = await rpc.call('notes.createUntitledNote', { project: project.id });

    expect(scoped.id).toBe(first.id);
    expect(scoped.projectIds).toStrictEqual([project.id]);
    expect((await rpc.call('notes.notes', { limit: 100 })).items).toHaveLength(1);
    const global = await rpc.call('notes.createUntitledNote', {});

    expect(global.id).toBe(first.id);
    expect(global.projectIds).toStrictEqual([]);
    await rpc.call('notes.updateNoteSelection', {
      noteId: first.id,
      expectedRevision: 0n,
      targets: []
    });
    expect((await rpc.call('notes.createUntitledNote', {})).id).toBe(first.id);
  }
);

test.server.stable(
  'new notes preserve captured work and explicitly named notes',
  async ({ rpc, expect }) => {
    const named = await rpc.call('notes.createNote', { title: 'Planned study' });
    const first = await rpc.call('notes.createUntitledNote', {});

    expect(first.id).not.toBe(named.id);
    await rpc.call('notes.postMessage', { noteId: first.id, text: 'My notes' });
    const second = await rpc.call('notes.createUntitledNote', {});

    expect(second.id).not.toBe(first.id);
    await rpc.call('notes.renameNote', { id: second.id, title: 'Next topic' });
    const third = await rpc.call('notes.createUntitledNote', {});

    expect(third.id).not.toBe(second.id);
    expect((await rpc.call('notes.createUntitledNote', {})).id).toBe(third.id);
    expect(
      (await rpc.call('notes.thread', { noteId: first.id, limit: 100 })).items[0]?.versions.at(-1)
        ?.text
    ).toBe('My notes');
    expect((await rpc.call('notes.note', { id: second.id })).title).toBe('Next topic');

    rpc.app.store.transaction(['notes'], (tx) => {
      tx.db.orm
        .insert(recordings)
        .values({ note_id: third.id, started_at: 1n, updated_at: 1n })
        .run();
    });
    const fourth = await rpc.call('notes.createUntitledNote', {});

    expect(fourth.id).not.toBe(third.id);
    await rpc.call('notes.captureNoteContext', {
      noteId: fourth.id,
      additionalNoteIds: [first.id],
      intentKey: 'draft-context',
      instruction: 'Keep this instruction',
      preferences: {}
    });
    const fifth = await rpc.call('notes.createUntitledNote', {});

    expect(fifth.id).not.toBe(fourth.id);
  }
);

test.server.stable(
  'first send atomically creates a visible note and first message',
  async ({ rpc, expect }) => {
    const initialMessage = { text: 'First saved note' };
    const { id } = await rpc.call('notes.createUntitledNote', { initialMessage });
    const before = await rpc.call('notes.thread', { noteId: id, limit: 100 });

    expect(
      (await rpc.call('notes.notes', { limit: 100 })).items.map((item) => item.id)
    ).toStrictEqual([id]);
    expect(before.items).toHaveLength(1);
    expect(before.items[0]?.versions.at(-1)?.text).toBe(initialMessage.text);
    await expect(
      rpc.call('notes.createUntitledNote', { initialMessage: { text: ' ' } })
    ).rejects.toMatchObject({ kind: 'invalid_input' });

    await rpc.reopen();
    const page = await rpc.call('notes.notes', { limit: 100 });
    const thread = await rpc.call('notes.thread', { noteId: id, limit: 100 });

    expect(page.items.map((note) => note.id)).toStrictEqual([id]);
    expect(thread.items).toHaveLength(1);
    expect(thread.items[0]?.versions.at(-1)?.text).toBe(initialMessage.text);
  }
);
