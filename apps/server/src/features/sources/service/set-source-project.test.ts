/** @file Verifies source reassignment and corresponding durable events. */

import type { ProjectId } from '@study/contracts';
import { plainBlock } from '@study/contracts';
import { sql } from '@study/db';
import { Database, ServerContext, transaction } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';

import { SourceStore } from '#server/features/sources/store/index';

import { Sources } from './index.ts';

test.server.stable(
  'assigning a ready unowned source emits an index event without reprocessing',
  async ({ databases, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const layer = Sources.layer.pipe(
      Layer.provideMerge(Layer.succeed(Database, { store: context }))
    );

    try {
      context.db.orm.run(
        sql`INSERT INTO projects (id, name, created_at, updated_at) VALUES (1, 'One', 1, 1)`
      );
      await Effect.runPromise(
        Effect.gen(function* () {
          const sources = yield* Sources;
          const source = yield* sources.createSource({
            name: 'a.txt',
            bytes: new Uint8Array([1]),
            projectId: null
          });
          const state = yield* sources.sourceProcessing(source.id);
          const document = {
            blocks: [plainBlock('paragraph' as const, 'hello', { type: 'page' as const, page: 1 })],
            meta: {
              extractor: null,
              extractorVersion: 1,
              provider: null,
              durationMs: null,
              pageCount: null,
              refiners: [],
              waitingFor: [],
              corrected: false,
              omissions: []
            }
          };
          const published = yield* transaction((tx) =>
            tx.store(SourceStore).publishSourceDocument({
              id: source.id,
              expectedRevision: 1,
              requestId: state.requestId!,
              document
            })
          ).pipe(Effect.provideService(Database, { store: context }));
          const assigned = yield* sources.setSourceProject({
            id: source.id,
            projectId: 1n as ProjectId
          });

          assert.strictEqual(assigned.projectId, 1n);
          assert.strictEqual(
            (yield* sources.sourceProcessing(source.id)).documentId,
            published.documentId
          );
          yield* sources.setSourceProject({ id: source.id, projectId: 1n as ProjectId });
          assert.strictEqual(
            context.db.orm.all(sql`SELECT * FROM workflow_events WHERE type = 'SourceIndexed'`)
              .length,
            1
          );
          assert.ok(
            (yield* Effect.flip(
              sources.setSourceProject({ id: source.id, projectId: 999n as ProjectId })
            )).kind === 'not_found'
          );
        }).pipe(Effect.provide(layer))
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'project reassignment preserves an explicit message attachment',
  async ({ databases, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const layer = Sources.layer.pipe(
      Layer.provideMerge(Layer.succeed(Database, { store: context }))
    );

    try {
      context.db.orm.run(
        sql`INSERT INTO projects (id, name, created_at, updated_at) VALUES (1, 'One', 1, 1), (2, 'Two', 1, 1)`
      );
      context.db.orm.run(
        sql`INSERT INTO notes (id,title,title_source,created_at,updated_at) VALUES (1, 'Note', 'user', 1, 1)`
      );
      context.db.orm.run(
        sql`INSERT INTO messages (id, note_id, role, created_at) VALUES (1, 1, 'user', 1)`
      );
      await Effect.runPromise(
        Effect.gen(function* () {
          const sources = yield* Sources;
          const source = yield* sources.createSource({
            name: 'a.txt',
            bytes: new Uint8Array([1]),
            projectId: 1n as ProjectId
          });

          context.db.orm.run(
            sql`INSERT INTO message_parts (message_id, ordinal, source_id, source_name, source_kind) VALUES (1, 0, ${source.id}, 'a.txt', 'text')`
          );
          yield* sources.setSourceProject({ id: source.id, projectId: 2n as ProjectId });
          assert.strictEqual((yield* sources.source(source.id)).projectId, 2n);
        }).pipe(Effect.provide(layer))
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
