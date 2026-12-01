import { recordings } from '@study/db';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises note draft reuse and first-capture persistence against real SQLite.      │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Verifies empty drafts are reused across concurrent requests and collections.           │
 * │ - Confirms captured notes and attachments prevent subsequent draft reuse.                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Calls real note services and isolated stores without replacing application               │
 * │ dependencies.                                                                            │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Layer } from 'effect';

import { Projects } from '#server/features/projects/index';
import { Settings } from '#server/features/settings/index';

import { Notes } from './index.ts';

test.server.stable(
  'new notes reuse one empty draft across concurrent requests and collections',
  async ({ feature, expect }) => {
    const host = await feature(Layer.mergeAll(Projects.layer, Notes.layer, Settings.layer));
    const notes = await host.use(Notes);
    const project = await (await host.use(Projects)).createProject({ name: 'Drafts' });
    const first = await notes.createUntitledNote({});
    const repeated = await Promise.all(
      Array.from({ length: 8 }, () => notes.createUntitledNote({}))
    );

    expect(repeated.every((note) => note.id === first.id)).toBe(true);
    const scoped = await notes.createUntitledNote({ project: project.id });

    expect(scoped.id).toBe(first.id);
    expect(scoped.projectIds).toStrictEqual([project.id]);
    expect((await notes.notes({ limit: 100 })).items).toHaveLength(1);
    const global = await notes.createUntitledNote({});

    expect(global.id).toBe(first.id);
    expect(global.projectIds).toStrictEqual([]);
    await notes.updateNoteSelection({ noteId: first.id, expectedRevision: 0n, targets: [] });
    expect((await notes.createUntitledNote({})).id).toBe(first.id);
  }
);

test.server.stable(
  'new notes preserve captured work and explicitly named notes',
  async ({ feature, expect }) => {
    const host = await feature(Layer.mergeAll(Notes.layer, Settings.layer));
    const notes = await host.use(Notes);
    const named = await notes.createNote({ title: 'Planned study' });
    const first = await notes.createUntitledNote({});

    expect(first.id).not.toBe(named.id);
    await notes.postMessage({ noteId: first.id, text: 'My notes' });
    const second = await notes.createUntitledNote({});

    expect(second.id).not.toBe(first.id);
    await notes.renameNote({ id: second.id, title: 'Next topic' });
    const third = await notes.createUntitledNote({});

    expect(third.id).not.toBe(second.id);
    expect((await notes.createUntitledNote({})).id).toBe(third.id);
    expect(
      (await notes.thread({ noteId: first.id, limit: 100 })).items[0]?.versions.at(-1)?.text
    ).toBe('My notes');
    expect((await notes.note(second.id)).title).toBe('Next topic');
    host.context.transaction(['notes'], (tx) => {
      tx.db.orm
        .insert(recordings)
        .values({ note_id: third.id, started_at: 1n, updated_at: 1n })
        .run();
    });
    const fourth = await notes.createUntitledNote({});

    expect(fourth.id).not.toBe(third.id);
    await notes.captureNoteContext({
      noteId: fourth.id,
      additionalNoteIds: [first.id],
      intentKey: 'draft-context',
      instruction: 'Keep this instruction',
      preferences: {}
    });
    expect((await notes.createUntitledNote({})).id).not.toBe(fourth.id);
  }
);

test.server.stable(
  'first send atomically creates a visible note and first message',
  async ({ feature, expect }) => {
    const notes = await (await feature(Layer.mergeAll(Notes.layer, Settings.layer))).use(Notes);
    const note = await notes.createUntitledNote({ initialMessage: { text: 'First saved note' } });

    expect((await notes.notes({ limit: 100 })).items.map((item) => item.id)).toStrictEqual([
      note.id
    ]);
    const thread = await notes.thread({ noteId: note.id, limit: 100 });

    expect(thread.items).toHaveLength(1);
    expect(thread.items[0]?.versions.at(-1)?.text).toBe('First saved note');
    await expect(notes.createUntitledNote({ initialMessage: { text: ' ' } })).rejects.toMatchObject(
      { kind: 'invalid_input' }
    );
    expect((await notes.notes({ limit: 100 })).items).toHaveLength(1);
  }
);
