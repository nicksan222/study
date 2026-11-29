/** @file Verifies source lookup, pagination and requests against persisted records. */

import type { SourceId } from '@study/contracts';
import { sql } from '@study/db';
import { Database, ServerContext } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer, Option } from 'effect';

import { Sources } from './index.ts';

test.server.stable(
  'sources service persists requests and pages, and rolls back invalid requests',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const layer = Sources.layer.pipe(
      Layer.provideMerge(Layer.succeed(Database, { store: context }))
    );

    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const sources = yield* Sources;
          const absent = 99999n as SourceId;

          assert.ok(Option.isNone(yield* sources.findSource(absent)));
          assert.ok((yield* Effect.flip(sources.source(absent))).kind === 'not_found');
          const input = {
            name: 'test.txt',
            bytes: new TextEncoder().encode('hello'),
            projectId: null
          };
          const first = yield* sources.createSource({ ...input, name: 'older.txt' });
          const second = yield* sources.createSource(input);
          const page = yield* sources.sources({ limit: 1 });

          assert.strictEqual(page.next, second.id);
          assert.ok((yield* sources.sources({ limit: 1, before: page.next! })).next === null);
          const named = yield* sources.sources({ limit: 1, nameContains: 'TEST.' });

          expect(named.items.map((item) => item.id)).toEqual([second.id]);
          expect(named.next).toBeNull();
          const state = yield* sources.sourceProcessing(first.id);

          assert.ok(
            (yield* Effect.flip(
              sources.requestSourceProcessing({ id: first.id, expectedRevision: 2 })
            )).kind === 'invalid_input'
          );
          expect(yield* sources.sourceProcessing(first.id)).toStrictEqual(state);
          assert.strictEqual(context.db.orm.all(sql`SELECT * FROM workflow_events`).length, 2);
          assert.ok(
            (yield* Effect.flip(
              sources.replaceSource({
                id: first.id,
                expectedRevision: 1,
                name: '   ',
                bytes: new Uint8Array([1])
              })
            )).kind === 'invalid_input'
          );
          assert.ok(
            (yield* Effect.flip(
              sources.replaceSource({
                id: first.id,
                expectedRevision: 1,
                name: 'empty.txt',
                bytes: new Uint8Array()
              })
            )).kind === 'invalid_input'
          );
          expect(yield* sources.sourceProcessing(first.id)).toStrictEqual(state);
          const next = yield* sources.requestSourceProcessing({
            id: first.id,
            expectedRevision: 1
          });

          assert.notStrictEqual(next.requestId, state.requestId);
          assert.strictEqual(context.db.orm.all(sql`SELECT * FROM workflow_events`).length, 3);
          assert.ok((yield* sources.sourceSnapshot({ id: first.id, revision: 1 })).kind === 'text');
        }).pipe(Effect.provide(layer))
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
