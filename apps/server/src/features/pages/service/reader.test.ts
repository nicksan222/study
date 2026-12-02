import { PagesRpc } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises authored Page reader behavior through real persistence boundaries.       │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Verifies exact authored readers and source-owned image revisions retain independent    │
 * │   identities across reopen.                                                              │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses isolated SQLite fixtures and real service dependencies; never opens live user data. │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { createBlock } from '@study/contracts';
import { SourcesRpc } from '@study/contracts';
import { sql } from '@study/db';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';
import { RpcTest } from 'effect/rpc';

import { Pages } from '#server/features/pages/index';
import { PagesRpcLive } from '#server/features/pages/rpc/index';
import { Sources } from '#server/features/sources/index';
import { SourcesRpcLive } from '#server/features/sources/rpc/index';
import { testLiveQueries } from '#testing/live-queries';

const body = (blocks: ReturnType<typeof createBlock>[]) => ({
  blocks,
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
});

const readerHost = (feature: test.server.Context['feature']) =>
  feature(
    Layer.mergeAll(
      PagesRpcLive.pipe(Layer.provide(testLiveQueries)),
      SourcesRpcLive.pipe(Layer.provide(testLiveQueries))
    ).pipe(Layer.provideMerge(Layer.mergeAll(Pages.layer, Sources.layer)))
  );

test.server.stable(
  'exact authored readers and source-owned image revisions retain independent identities across reopen',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const host = await readerHost(feature);
    const saved = await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const rpc = yield* RpcTest.makeClient(PagesRpc.merge(SourcesRpc));
          const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
          const source = yield* rpc['sources.createSource']({
            projectId: null,
            name: 'retained.png',
            bytes
          });
          const other = yield* rpc['sources.createSource']({
            projectId: null,
            name: 'retained.png',
            bytes: new Uint8Array([...bytes, 1])
          });

          assert.notStrictEqual(source.id, other.id);
          assert.strictEqual((yield* rpc['sources.source']({ id: source.id })).id, source.id);
          const imageBlock = createBlock({
            type: 'image',
            sourceId: source.id,
            revision: 1,
            alt: 'Retained'
          });
          const empty = createBlock({ type: 'paragraph', inlines: [] });
          const document = body([imageBlock, empty]);
          const authored = yield* rpc['pages.create']({
            createKey: crypto.randomUUID(),
            title: 'Reader',
            document,
            inputs: [],
            citations: []
          });

          assert.ok(authored.version);
          const original = yield* rpc['pages.version']({ id: authored.version.id });

          expect(original.document).toStrictEqual(document);
          const another = yield* rpc['pages.create']({
            createKey: crypto.randomUUID(),
            title: 'Other',
            document: body([createBlock({ type: 'paragraph', inlines: [] })]),
            inputs: [],
            citations: []
          });

          assert.ok(another.version);
          assert.notStrictEqual(original.snapshotId, another.version.snapshotId);
          assert.notStrictEqual(original.pageId, another.id);
          assert.ok(original.document.blocks[0]?.content.type === 'image');
          const image = yield* rpc['sources.exportRevision']({
            sourceId: original.document.blocks[0].content.sourceId,
            revision: BigInt(original.document.blocks[0].content.revision)
          });

          assert.ok(image.mime === 'image/png');
          expect(image.bytes).toStrictEqual(bytes);
          const revised = yield* rpc['pages.save']({
            pageId: authored.id,
            expectedVersionId: original.id,
            key: 'remove-image',
            document: body([empty])
          });
          const next = yield* rpc['pages.version']({ id: revised.submittedVersionId });

          assert.ok(next.document.blocks.some((block) => block.content.type === 'image') === false);
          expect(yield* rpc['pages.version']({ id: original.id })).toStrictEqual(original);
          assert.strictEqual(host.context.db.orm.get(sql`SELECT count(*) n FROM materials`)?.n, 0n);

          return { original, image, source };
        })
      )
    );

    await host.reopen();
    await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const rpc = yield* RpcTest.makeClient(PagesRpc.merge(SourcesRpc));

          expect(yield* rpc['pages.version']({ id: saved.original.id })).toStrictEqual(
            saved.original
          );
          expect(
            yield* rpc['sources.exportRevision']({ sourceId: saved.source.id, revision: 1n })
          ).toStrictEqual(saved.image);
          expect(host.context.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
        })
      )
    );
  }
);

test.server.stable(
  'authored history retirement removes its exact reader body while an independent version retains image bytes',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const host = await readerHost(feature);
    const saved = await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const rpc = yield* RpcTest.makeClient(PagesRpc.merge(SourcesRpc));
          const source = yield* rpc['sources.createSource']({
            projectId: null,
            name: 'history.png',
            bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
          });
          const block = createBlock({
            type: 'image',
            sourceId: source.id,
            revision: 1,
            alt: 'History'
          });
          const document = body([block]);
          const authored = yield* rpc['pages.create']({
            createKey: crypto.randomUUID(),
            title: 'History reader',
            document,
            inputs: [],
            citations: []
          });

          assert.ok(authored.version);
          const next = yield* rpc['pages.save']({
            pageId: authored.id,
            expectedVersionId: authored.version.id,
            key: 'next',
            document
          });
          const before = yield* rpc['pages.version']({ id: authored.version.id });
          const after = yield* rpc['pages.version']({ id: next.submittedVersionId });
          const preview = yield* rpc['pages.previewHistory']({
            pageId: authored.id,
            keepLatest: 1
          });

          yield* rpc['pages.retireHistory']({
            pageId: authored.id,
            keepLatest: 1,
            token: preview.token
          });
          assert.ok(
            (yield* Effect.flip(rpc['pages.version']({ id: before.id }))).kind === 'not_found'
          );
          assert.strictEqual(
            host.context.db.orm.get(
              sql`SELECT 1 FROM document_assets WHERE document_id=${before.snapshotId}`
            ),
            undefined
          );
          assert.ok(
            host.context.db.orm.get(
              sql`SELECT 1 FROM document_assets WHERE document_id=${after.snapshotId}`
            )
          );

          return { before, after, source };
        })
      )
    );

    await host.reopen();
    await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const rpc = yield* RpcTest.makeClient(PagesRpc.merge(SourcesRpc));

          assert.ok(
            (yield* Effect.flip(rpc['pages.version']({ id: saved.before.id }))).kind === 'not_found'
          );
          expect(yield* rpc['pages.version']({ id: saved.after.id })).toStrictEqual(saved.after);
          const image = yield* rpc['sources.exportRevision']({
            sourceId: saved.source.id,
            revision: 1n
          });

          assert.ok(image.mime === 'image/png');
          assert.ok(image.bytes.length);
          expect(host.context.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
        })
      )
    );
  }
);
