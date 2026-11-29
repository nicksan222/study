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
import { sql } from '@study/db';
import { test } from '@study/testing';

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

test.server.stable(
  'exact authored readers and source-owned image revisions retain independent identities across reopen',
  async ({ rpc, server, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const source = await rpc.call('sources.createSource', {
      projectId: null,
      name: 'retained.png',
      bytes
    });
    const other = await rpc.call('sources.createSource', {
      projectId: null,
      name: 'retained.png',
      bytes: new Uint8Array([...bytes, 1])
    });

    assert.notStrictEqual(source.id, other.id);
    assert.strictEqual((await rpc.call('sources.source', { id: source.id })).id, source.id);
    const imageBlock = createBlock({
      type: 'image',
      sourceId: source.id,
      revision: 1,
      alt: 'Retained'
    });
    const empty = createBlock({ type: 'paragraph', inlines: [] });
    const document = body([imageBlock, empty]);
    const authored = await rpc.call('pages.create', {
      createKey: crypto.randomUUID(),
      title: 'Reader',
      document,
      inputs: [],
      citations: []
    });

    assert.ok(authored.version);
    const original = await rpc.call('pages.version', { id: authored.version.id });

    expect(original.document).toStrictEqual(document);
    const another = await rpc.call('pages.create', {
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
    const image = await rpc.call('sources.exportRevision', {
      sourceId: original.document.blocks[0].content.sourceId,
      revision: BigInt(original.document.blocks[0].content.revision)
    });

    assert.ok(image.mime === 'image/png');
    expect(image.bytes).toStrictEqual(bytes);
    const revised = await rpc.call('pages.save', {
      pageId: authored.id,
      expectedVersionId: original.id,
      key: 'remove-image',
      document: body([empty])
    });
    const next = await rpc.call('pages.version', { id: revised.submittedVersionId });

    assert.ok(next.document.blocks.some((block) => block.content.type === 'image') === false);
    expect(await rpc.call('pages.version', { id: original.id })).toStrictEqual(original);
    assert.strictEqual(server.store.db.orm.get(sql`SELECT count(*) n FROM materials`)?.n, 0n);

    await rpc.reopen();

    expect(await rpc.call('pages.version', { id: original.id })).toStrictEqual(original);
    expect(
      await rpc.call('sources.exportRevision', { sourceId: source.id, revision: 1n })
    ).toStrictEqual(image);
    expect(server.store.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);

test.server.stable(
  'authored history retirement removes its exact reader body while an independent version retains image bytes',
  async ({ rpc, server, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const source = await rpc.call('sources.createSource', {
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
    const authored = await rpc.call('pages.create', {
      createKey: crypto.randomUUID(),
      title: 'History reader',
      document,
      inputs: [],
      citations: []
    });

    assert.ok(authored.version);
    const next = await rpc.call('pages.save', {
      pageId: authored.id,
      expectedVersionId: authored.version.id,
      key: 'next',
      document
    });
    const before = await rpc.call('pages.version', { id: authored.version.id });
    const after = await rpc.call('pages.version', { id: next.submittedVersionId });
    const preview = await rpc.call('pages.previewHistory', {
      pageId: authored.id,
      keepLatest: 1
    });

    await rpc.call('pages.retireHistory', {
      pageId: authored.id,
      keepLatest: 1,
      token: preview.token
    });
    await expect(rpc.call('pages.version', { id: before.id })).rejects.toMatchObject({
      kind: 'not_found'
    });
    assert.strictEqual(
      server.store.db.orm.get(
        sql`SELECT 1 FROM document_assets WHERE document_id=${before.snapshotId}`
      ),
      undefined
    );
    assert.ok(
      server.store.db.orm.get(
        sql`SELECT 1 FROM document_assets WHERE document_id=${after.snapshotId}`
      )
    );

    await rpc.reopen();

    await expect(rpc.call('pages.version', { id: before.id })).rejects.toMatchObject({
      kind: 'not_found'
    });
    expect(await rpc.call('pages.version', { id: after.id })).toStrictEqual(after);
    const image = await rpc.call('sources.exportRevision', {
      sourceId: source.id,
      revision: 1n
    });

    assert.ok(image.mime === 'image/png');
    assert.ok(image.bytes.length);
    expect(server.store.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);
