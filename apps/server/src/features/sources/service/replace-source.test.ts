/** @file Verifies that replacement preserves source identity and exact original bytes via RPC. */

import { sql } from '@study/db';
import { test } from '@study/testing';

import { Sources } from './index.ts';

const originals = {
  image: { name: 'image.png', bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0]) },
  audio: { name: 'audio.wav', bytes: new TextEncoder().encode('RIFF0000WAVE') },
  video: {
    name: 'video.mp4',
    bytes: new Uint8Array([0, 0, 0, 12, 102, 116, 121, 112, 105, 115, 111, 109])
  }
};

for (const kind of ['image', 'audio', 'video', 'link'] as const)
  test.server.stable(
    `replacement from ${kind} retains original revision exports with independent source identity`,
    async ({ rpc, assert: assertions, expect }) => {
      const assert: test.Assert = assertions;
      const { db } = rpc.app.store;
      const source =
        kind === 'link'
          ? await rpc.call('sources.addLink', {
              projectId: null,
              url: 'https://example.com/original'
            })
          : await rpc.call('sources.createSource', { projectId: null, ...originals[kind] });
      const snapshot = (revision: number) =>
        rpc.app.nativeRuntime.runPromise(
          Sources.use((sources) => sources.sourceSnapshot({ id: source.id, revision }))
        );
      const original = await snapshot(1);

      assert.strictEqual(original.kind, kind);
      const bytes = new TextEncoder().encode('Replacement text');

      await rpc.call('sources.replaceSource', {
        id: source.id,
        expectedRevision: 1,
        name: 'replacement.txt',
        bytes
      });
      assert.strictEqual((await rpc.call('sources.source', { id: source.id })).id, source.id);
      assert.strictEqual((await rpc.call('sources.sources', { limit: 10 })).items.length, 1);
      const replacement = await snapshot(2);

      assert.ok(replacement.kind === 'text');
      assert.ok(replacement.mime === 'text/plain');
      expect(replacement.bytes).toStrictEqual(bytes);
      expect(await snapshot(1)).toStrictEqual(original);
      const oldExport = await rpc.call('sources.exportRevision', {
        sourceId: source.id,
        revision: 1n
      });
      const newExport = await rpc.call('sources.exportRevision', {
        sourceId: source.id,
        revision: 2n
      });

      expect(oldExport.bytes).toStrictEqual(original.bytes);
      expect(newExport.bytes).toStrictEqual(bytes);
      assert.strictEqual(oldExport.name, `source-${source.id}-revision-1`);
      assert.strictEqual(newExport.name, 'replacement.txt');
      assert.strictEqual(db.orm.get(sql`SELECT count(*) n FROM materials`)?.n, 0n);
      assert.strictEqual(db.orm.get(sql`SELECT count(*) n FROM pages`)?.n, 0n);
      expect(db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
    }
  );

test.server.stable(
  'invalid replacement names and bytes leave the active request and original revision intact',
  async ({ rpc, expect }) => {
    const { db } = rpc.app.store;
    const bytes = new TextEncoder().encode('original');
    const original = await rpc.call('sources.createSource', {
      name: 'test.txt',
      bytes,
      projectId: null
    });
    const id = original.id;
    const before = await rpc.call('sources.sourceProcessing', { id });

    for (const input of [
      { name: '   ', bytes: new Uint8Array([1]) },
      { name: 'empty.txt', bytes: new Uint8Array() }
    ]) {
      await expect(
        rpc.call('sources.replaceSource', { ...input, id, expectedRevision: 1 })
      ).rejects.toMatchObject({ kind: 'invalid_input' });
    }

    expect(await rpc.call('sources.sourceProcessing', { id })).toStrictEqual(before);
    expect(await rpc.call('sources.sourceExport', { id })).toStrictEqual({
      source: original,
      bytes
    });
    expect(db.orm.get(sql`SELECT count(*) n FROM workflow_events`)?.n).toBe(1n);
  }
);
