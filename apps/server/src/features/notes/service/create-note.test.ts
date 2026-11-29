/** @file Exercises named note creation via native HTTP RPC. */

import { test } from '@study/testing';
import { Effect } from 'effect';

test.server.stable(
  'creates a named note with a normalized user title in its project',
  async ({ rpc, expect }) => {
    await rpc.runPromise(
      Effect.gen(function* () {
        const client = rpc.client;
        const project = yield* client['projects.createProject']({ name: 'Test' });
        const note = yield* client['notes.createNote']({ project: project.id, title: ' First ' });

        expect(note).toMatchObject({
          title: 'First',
          titleSource: 'user',
          projectIds: [project.id]
        });
        expect(yield* client['notes.note']({ id: note.id })).toEqual(note);
        expect(
          yield* Effect.flip(client['notes.createNote']({ project: project.id, title: ' ' }))
        ).toMatchObject({ kind: 'invalid_input' });
      })
    );
  }
);
