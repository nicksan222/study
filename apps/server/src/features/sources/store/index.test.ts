import { plainBlock } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Checks source store persistence, revision history, processing state, and snapshot  │
 * │ consistency in SQLite.                                                                   │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exercises snapshots survive replacement and stale publications leave no document.      │
 * │ - Checks focused behavior using the file’s test fixtures.                                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Builds feature behavior through its service, store, RPC, or workflow test layer;         │
 * │ fixtures stay local to these tests.                                                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { sql } from '@study/db';
import { transaction, useStore } from '@study/server';
import { test } from '@study/testing';
import { Layer, Option } from 'effect';

import { SourceStore, SourceProcessingStore, SourceSnapshotStore } from './index.ts';

const input = {
  name: 'test.txt',
  kind: 'text' as const,
  mime: 'text/plain',
  origin: 'import' as const,
  projectId: null,
  uri: 'https://example.com/original',
  bytes: new TextEncoder().encode('first'),
  requestId: 'request-1'
};

const document = {
  blocks: [plainBlock('paragraph' as const, 'hello', { type: 'page' as const, page: 1 })],
  meta: {
    extractor: null as string | null,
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

test.server.stable(
  'snapshots survive replacement and stale publications leave no document',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const host = await feature(Layer.empty);
    const source = await host.run(transaction((tx) => tx.store(SourceStore).createSource(input)));
    const publish = (requestId: string, expectedRevision: number, published = document) =>
      transaction((tx) =>
        tx.store(SourceStore).publishSourceDocument({
          id: source.id,
          expectedRevision,
          requestId,
          document: published
        })
      );
    const requestProcessing = (requestId: string) =>
      host.run(
        transaction((tx) =>
          tx
            .store(SourceStore)
            .requestSourceProcessing({ id: source.id, expectedRevision: 2, requestId })
        )
      );
    const processedDocument = async () =>
      (
        await host.run(
          (await host.run(useStore(SourceProcessingStore))).sourceProcessing(source.id)
        )
      ).documentId;
    const originalBytes = async () =>
      new TextDecoder().decode(
        (
          await host.run(
            (await host.run(useStore(SourceSnapshotStore))).sourceSnapshot({
              id: source.id,
              revision: 1
            })
          )
        ).bytes
      );
    const snapshotCount = () =>
      host.context.db.orm.get<{ count: bigint }>(
        sql`SELECT count(*) AS count FROM content_snapshots`
      )?.count;

    assert.strictEqual(source.sizeBytes, 5n);
    assert.ok(
      Buffer.from(source.sha256).toString('hex') ===
        'a7937b64b8caa58f03721bb6bacf5c78cb235febe0e70b1b84cd99541461a08e'
    );
    await host.run(
      transaction((tx) =>
        tx.store(SourceStore).replaceSourceInput({
          id: source.id,
          expectedRevision: 1,
          bytes: new TextEncoder().encode('second'),
          kind: 'pdf',
          mime: 'application/pdf',
          uri: 'https://example.com/replacement',
          requestId: 'request-2'
        })
      )
    );
    await expect(
      host.run(
        transaction((tx) =>
          tx.store(SourceStore).replaceSourceInput({
            id: source.id,
            expectedRevision: 1,
            bytes: new TextEncoder().encode('bad'),
            requestId: 'stale'
          })
        )
      )
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    const updated = await host.run((await host.run(useStore(SourceStore))).source(source.id));

    assert.strictEqual(updated.sizeBytes, 6n);
    assert.ok(
      Buffer.from(updated.sha256).toString('hex') ===
        '16367aacb67a4a017c8da8ab95682ccb390863780f7114dda0a0e0c55644c7c4'
    );
    const old = await host.run(
      (await host.run(useStore(SourceSnapshotStore))).sourceSnapshot({ id: source.id, revision: 1 })
    );

    assert.ok(old.kind === 'text');
    assert.ok(old.mime === 'text/plain');
    assert.ok(old.uri === 'https://example.com/original');
    assert.strictEqual(await originalBytes(), 'first');
    await expect(host.run(publish('request-1', 1))).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    await expect(host.run(publish('request-1', 2))).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    assert.strictEqual(await processedDocument(), null);
    assert.strictEqual(snapshotCount(), 0n);
    await requestProcessing('request-3');
    await expect(host.run(publish('request-2', 2))).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    await expect(
      host.run(
        transaction((tx) => {
          tx.store(SourceStore).publishSourceDocument({
            id: source.id,
            expectedRevision: 2,
            requestId: 'request-3',
            document
          });

          throw new Error('rollback');
        })
      )
    ).rejects.toMatchObject({ kind: 'internal' });
    assert.strictEqual(snapshotCount(), 0n);
    assert.strictEqual(await processedDocument(), null);
    const { documentId: id } = await host.run(publish('request-3', 2));

    assert.strictEqual(
      host.context.db.orm.get<{ count: bigint }>(sql`SELECT count(*) AS count FROM blocks`)?.count,
      1n
    );
    await requestProcessing('request-4');
    await expect(
      host.run(
        publish('request-4', 2, {
          ...document,
          meta: { ...document.meta, extractor: 'nonexistent' }
        })
      )
    ).rejects.toMatchObject({ kind: 'not_found' });
    assert.strictEqual(snapshotCount(), 1n);
    assert.strictEqual(await processedDocument(), id);
    await host.reopen();
    assert.strictEqual(await processedDocument(), id);
    assert.strictEqual(await originalBytes(), 'first');
  }
);

test.server.stable(
  'source reads distinguish absence and enforce bounded pagination',
  async ({ feature, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const { run } = await feature(Layer.empty);
    const create = () => run(transaction((tx) => tx.store(SourceStore).createSource(input)));
    const a = await create();
    const b = await create();
    const store = await run(useStore(SourceStore));

    expect((await run(store.sources({ limit: 1 }))).map((s) => s.id)).toStrictEqual([b.id]);
    expect((await run(store.sources({ limit: 1, before: b.id }))).map((s) => s.id)).toStrictEqual([
      a.id
    ]);
    assert.ok(Option.isNone(await run(store.findSource(999n as typeof a.id))));
    await expect(run(store.source(999n as typeof a.id))).rejects.toMatchObject({
      kind: 'not_found'
    });
    await expect(run(store.sources({ limit: 0 }))).rejects.toMatchObject({ kind: 'invalid_input' });
  }
);
