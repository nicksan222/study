/** @file Exercises source RPC results and typed failures over the native HTTP endpoint. */

import type { ContentSnapshotId, SourceId } from '@study/contracts';
import { test } from '@study/testing';
import { Option } from 'effect';

test.server.stable(
  'RPC handlers use the source service and return canonical failures',
  async ({ rpc: { call }, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const id = 9999n as SourceId;

    await expect(call('sources.source', { id })).rejects.toMatchObject({ kind: 'not_found' });
    assert.ok(Option.isNone(await call('sources.findSource', { id })));
    const link = await call('sources.addLink', {
      url: 'https://example.org/path',
      projectId: null
    });

    await expect(
      call('sources.addLink', { url: 'file:///tmp/test', projectId: null })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    const linkExport = await call('sources.sourceExport', { id: link.id });

    assert.strictEqual(new TextDecoder().decode(linkExport.bytes), link.uri);
    assert.strictEqual(linkExport.source.uri, link.uri);
    assert.ok(link.kind === 'link');
    assert.ok(link.uri === 'https://example.org/path');
    const created = await call('sources.createSource', {
      name: 'test.txt',
      bytes: new Uint8Array([1]),
      projectId: null
    });

    assert.strictEqual((await call('sources.source', { id: created.id })).id, created.id);
    expect((await call('sources.sourceExport', { id: created.id })).bytes).toStrictEqual(
      new Uint8Array([1])
    );
    await expect(
      call('sources.correctBlock', {
        id: created.id,
        documentId: 1n as ContentSnapshotId,
        ordinal: 0,
        before: 'x',
        after: 'y'
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    const replaced = await call('sources.replaceSource', {
      id: created.id,
      expectedRevision: 1,
      name: '  image.png  ',
      bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
    });

    assert.strictEqual(replaced.revision, 2);
    assert.ok((await call('sources.source', { id: created.id })).mime === 'image/png');
    assert.strictEqual(await call('sources.deleteSource', { id: created.id }), true);
    assert.ok(Option.isNone(await call('sources.findSource', { id: created.id })));
    assert.strictEqual(await call('sources.deleteSource', { id: created.id }), false);
    assert.strictEqual(await call('sources.deleteSource', { id }), false);
  }
);
