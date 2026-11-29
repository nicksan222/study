/** @file Verifies atomic creation and independent original bytes via source RPC. */

import { sql } from '@study/db';
import { test } from '@study/testing';

test.server.stable(
  'acquisition atomically retains independent originals without authoring documents or source Materials',
  async ({ rpc, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const { db } = rpc.app.store;
    const bytes = new TextEncoder().encode('Independent identical bytes');
    const input = { name: 'same.txt', bytes, projectId: null };
    const first = await rpc.call('sources.createSource', input);
    const second = await rpc.call('sources.createSource', input);

    assert.notStrictEqual(first.id, second.id);
    assert.strictEqual((await rpc.call('sources.sources', { limit: 10 })).items.length, 2);

    for (const source of [first, second]) {
      const original = await rpc.call('sources.exportRevision', {
        sourceId: source.id,
        revision: 1n
      });

      expect(original.bytes).toStrictEqual(bytes);
      assert.ok((await rpc.call('sources.sourceProcessing', { id: source.id })).requestId);
      assert.strictEqual(await rpc.call('sources.currentExtraction', { id: source.id }), null);
    }

    assert.strictEqual(db.orm.get(sql`SELECT count(*) n FROM materials`)?.n, 0n);
    assert.strictEqual(db.orm.get(sql`SELECT count(*) n FROM pages`)?.n, 0n);
    db.exec(
      "CREATE TRIGGER reject_acquisition BEFORE INSERT ON workflow_events WHEN NEW.type='SourceProcessingRequested' BEGIN SELECT RAISE(ABORT,'injected acquisition failure'); END"
    );
    await expect(
      rpc.call('sources.createSource', { ...input, name: 'rollback.txt' })
    ).rejects.toBeDefined();
    assert.strictEqual(db.orm.get(sql`SELECT count(*) n FROM sources`)?.n, 2n);
    assert.strictEqual(db.orm.get(sql`SELECT count(*) n FROM source_snapshots`)?.n, 2n);
    assert.strictEqual((await rpc.call('sources.source', { id: first.id })).id, first.id);
  }
);
