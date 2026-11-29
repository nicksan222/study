/** @file Exercises note listing and missing reads via native HTTP RPC. */

import type { NoteId } from '@study/contracts';
import { test } from '@study/testing';
import { Effect, Option } from 'effect';

test.server.stable('note lists paginate within the selected scope', async ({ rpc, expect }) => {
  await rpc.runPromise(
    Effect.gen(function* () {
      const client = rpc.client;
      const list = client['notes.notes'];
      const project = yield* client['projects.createProject']({ name: 'Test' });
      const first = yield* client['notes.createNote']({ project: project.id, title: 'First' });
      const second = yield* client['notes.createNote']({ project: project.id, title: 'Second' });
      const page = yield* list({ limit: 1 });

      expect(page.items.map((note) => note.id)).toEqual([second.id]);
      expect(page.next).toEqual({ updatedAt: second.updatedAt, id: second.id });
      const rest = yield* list({ limit: 1, before: page.next! });

      expect(rest.items.map((note) => note.id)).toEqual([first.id]);
      expect(rest.next).toBeNull();
      const global = yield* client['notes.createNote']({ title: 'Projectless' });
      const scoped = yield* list({ limit: 1, project: project.id });

      expect(scoped.items.map((note) => note.id)).toEqual([second.id]);
      expect(
        (yield* list({
          limit: 1,
          project: project.id,
          before: scoped.next!
        })).items.map((note) => note.id)
      ).toEqual([first.id]);
      expect((yield* list({ limit: 100, project: null })).items.map((note) => note.id)).toEqual([
        global.id
      ]);
      expect((yield* list({ limit: 1 })).items.map((note) => note.id)).toEqual([global.id]);

      const absent = 999n as NoteId;

      expect(Option.isNone(yield* client['notes.findNote']({ id: absent }))).toBe(true);
      expect(yield* Effect.flip(client['notes.note']({ id: absent }))).toMatchObject({
        kind: 'not_found'
      });
    })
  );
});
