/** @file Exercises note creation and draft reuse over native HTTP RPC with real SQLite. */

import { recordings } from '@study/db';
import { test } from '@study/testing';
import { Effect } from 'effect';

test.server.stable(
  'new notes reuse one empty draft across concurrent requests and collections',
  async ({ rpc, expect }) => {
    await rpc.runPromise(
      Effect.gen(function* () {
        const client = rpc.client;
        const createUntitledNote = client['notes.createUntitledNote'];
        const project = yield* client['projects.createProject']({ name: 'Drafts' });
        const first = yield* createUntitledNote({});
        const repeated = yield* Effect.all(
          Array.from({ length: 8 }, () => createUntitledNote({})),
          { concurrency: 'unbounded' }
        );

        expect(repeated.every((note) => note.id === first.id)).toBe(true);
        const scoped = yield* createUntitledNote({ project: project.id });

        expect(scoped.id).toBe(first.id);
        expect(scoped.projectIds).toStrictEqual([project.id]);
        expect((yield* client['notes.notes']({ limit: 100 })).items).toHaveLength(1);
        const global = yield* createUntitledNote({});

        expect(global.id).toBe(first.id);
        expect(global.projectIds).toStrictEqual([]);
        yield* client['notes.updateNoteSelection']({
          noteId: first.id,
          expectedRevision: 0n,
          targets: []
        });
        expect((yield* createUntitledNote({})).id).toBe(first.id);
      })
    );
  }
);

test.server.stable(
  'new notes preserve captured work and explicitly named notes',
  async ({ rpc, expect }) => {
    await rpc.runPromise(
      Effect.gen(function* () {
        const client = rpc.client;
        const createUntitledNote = client['notes.createUntitledNote'];
        const named = yield* client['notes.createNote']({ title: 'Planned study' });
        const first = yield* createUntitledNote({});

        expect(first.id).not.toBe(named.id);
        yield* client['notes.postMessage']({ noteId: first.id, text: 'My notes' });
        const second = yield* createUntitledNote({});

        expect(second.id).not.toBe(first.id);
        yield* client['notes.renameNote']({ id: second.id, title: 'Next topic' });
        const third = yield* createUntitledNote({});

        expect(third.id).not.toBe(second.id);
        expect((yield* createUntitledNote({})).id).toBe(third.id);
        expect(
          (yield* client['notes.thread']({ noteId: first.id, limit: 100 })).items[0]?.versions.at(
            -1
          )?.text
        ).toBe('My notes');
        expect((yield* client['notes.note']({ id: second.id })).title).toBe('Next topic');

        rpc.app.store.transaction(['notes'], (tx) => {
          tx.db.orm
            .insert(recordings)
            .values({ note_id: third.id, started_at: 1n, updated_at: 1n })
            .run();
        });
        const fourth = yield* createUntitledNote({});

        expect(fourth.id).not.toBe(third.id);
        yield* client['notes.captureNoteContext']({
          noteId: fourth.id,
          additionalNoteIds: [first.id],
          intentKey: 'draft-context',
          instruction: 'Keep this instruction',
          preferences: {}
        });
        const fifth = yield* createUntitledNote({});

        expect(fifth.id).not.toBe(fourth.id);
      })
    );
  }
);

test.server.stable(
  'first send atomically creates a visible note and first message',
  async ({ rpc, expect }) => {
    const initialMessage = { text: 'First saved note' };
    const id = await rpc.runPromise(
      Effect.gen(function* () {
        const client = rpc.client;
        const note = yield* client['notes.createUntitledNote']({ initialMessage });

        expect(
          (yield* client['notes.notes']({ limit: 100 })).items.map((item) => item.id)
        ).toStrictEqual([note.id]);
        const thread = yield* client['notes.thread']({ noteId: note.id, limit: 100 });

        expect(thread.items).toHaveLength(1);
        expect(thread.items[0]?.versions.at(-1)?.text).toBe(initialMessage.text);
        expect(
          yield* Effect.flip(client['notes.createUntitledNote']({ initialMessage: { text: ' ' } }))
        ).toMatchObject({ kind: 'invalid_input' });

        return note.id;
      })
    );

    await rpc.reopen();
    const page = await rpc.runPromise(rpc.client['notes.notes']({ limit: 100 }));
    const thread = await rpc.runPromise(rpc.client['notes.thread']({ noteId: id, limit: 100 }));

    expect(page.items.map((note) => note.id)).toStrictEqual([id]);
    expect(thread.items).toHaveLength(1);
    expect(thread.items[0]?.versions.at(-1)?.text).toBe(initialMessage.text);
  }
);
