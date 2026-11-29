import { MaterialsRpc, NotesRpc } from '@study/contracts';
import type { MaterialContentInput } from '@study/contracts';
import { Database, ServerContext } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';
import { RpcTest } from 'effect/rpc';

import { Materials } from '#server/features/materials/index';
import { Notes } from '#server/features/notes/index';
import { NotesRpcLive } from '#server/features/notes/rpc/index';
import { Settings } from '#server/features/settings/index';
import { testLiveQueries } from '#testing/live-queries';
import { materialRpcHandlers } from '#testing/material-rpc';

const content = {
  kind: 'flashcards',
  cards: [{ front: 'flowchart TD\nA-->B', back: 'Answer' }]
} satisfies MaterialContentInput;

test.server.stable(
  'native RPC creates an uncollected material shared by quick notes and preserves it after note deletion',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    let context = new ServerContext(await location.open());
    const handlers = () =>
      Layer.mergeAll(materialRpcHandlers, NotesRpcLive.pipe(Layer.provide(testLiveQueries))).pipe(
        Layer.provide(Layer.mergeAll(Materials.layer, Notes.layer, Settings.layer)),
        Layer.provideMerge(Layer.succeed(Database, { store: context }))
      );

    try {
      const saved = await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const materials = yield* RpcTest.makeClient(MaterialsRpc, { flatten: true });
            const notes = yield* RpcTest.makeClient(NotesRpc, { flatten: true });
            const material = yield* materials('materials.create', { title: 'Library', content });
            const first = yield* notes('notes.createNote', { title: 'First' });
            const second = yield* notes('notes.createNote', { title: 'Second' });

            for (const note of [first, second])
              yield* materials('materials.attach', {
                noteId: note.id,
                materialId: material.id
              });

            yield* materials('materials.detach', { noteId: first.id, materialId: material.id });
            assert.strictEqual(
              (yield* materials('materials.materials', {
                noteId: second.id,
                limit: 10,
                archived: false
              })).items[0]?.id,
              material.id
            );
            assert.strictEqual(
              (yield* materials('materials.materials', {
                noteId: first.id,
                limit: 10,
                archived: false
              })).items.length,
              0
            );
            yield* notes('notes.deleteNote', { id: second.id });

            return material;
          }).pipe(Effect.provide(handlers()))
        )
      );

      context.close();
      context = new ServerContext(await location.open());
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const materials = yield* RpcTest.makeClient(MaterialsRpc, { flatten: true });
            const reopened = yield* materials('materials.material', { id: saved.id });

            assert.strictEqual(reopened.version.id, saved.version.id);
            expect(reopened.version.content).toStrictEqual(saved.version.content);
            assert.strictEqual(
              (yield* materials('materials.materials', { limit: 10, archived: false })).items[0]
                ?.id,
              saved.id
            );
          }).pipe(Effect.provide(handlers()))
        )
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
