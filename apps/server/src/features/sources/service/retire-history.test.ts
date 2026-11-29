/** @file Verifies exact source history, retirement fences, and rollback over HTTP RPC. */

import { plainBlock } from '@study/contracts';
import { sql } from '@study/db';
import { transaction } from '@study/server';
import { test } from '@study/testing';
import { Effect } from 'effect';

import { Sources } from '#server/features/sources/index';
import { SourceStore } from '#server/features/sources/store/index';

const document = (text: string) => ({
  blocks: [plainBlock('paragraph', text, { type: 'paragraph', index: 0 })],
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

function setup() {
  return Effect.gen(function* () {
    const sources = yield* Sources;
    const bytes = new TextEncoder().encode('Original bytes');
    const source = yield* sources.createSource({ name: 'history.txt', bytes, projectId: null });
    const snapshots = [];

    for (const text of ['First extraction', 'Corrected extraction', 'Current extraction']) {
      const state = yield* sources.requestSourceProcessing({ id: source.id, expectedRevision: 1 });
      const result = yield* transaction((tx) =>
        tx.store(SourceStore).publishSourceDocument({
          id: source.id,
          expectedRevision: 1,
          requestId: state.requestId!,
          document: document(text)
        })
      );

      snapshots.push(result.documentId);
    }

    return { source, bytes, snapshots };
  });
}

test.server.stable(
  'source history respects authored and raw citation pins even after private reply captures have gone',
  async ({ rpc, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const { db } = rpc.app.store;
    const saved = await rpc.app.nativeRuntime.runPromise(setup());
    const [first, second] = saved.snapshots;

    assert.ok(first && second);
    const copy = await rpc.call('pages.copySource', {
      createKey: 'history-copy',
      title: 'Independent copy',
      sourceId: saved.source.id,
      revision: 1n,
      snapshotId: first
    });

    db.exec(
      "INSERT INTO notes(id,title,title_source,created_at,updated_at) VALUES(1,'Raw copy','user',1,1); INSERT INTO messages(id,note_id,role,created_at) VALUES(1,1,'assistant',1); INSERT INTO message_versions(id,message_id,number,origin,status,text,created_at) VALUES(1,1,1,'typed','complete','Historic [1]',1)"
    );
    db.orm.run(
      sql`INSERT INTO citations(version_id,marker,source_id,source_revision,document_id,source_name,anchor,quote) VALUES(1,1,${saved.source.id},1,${second},'history.txt','{"type":"paragraph","index":0}','Corrected extraction')`
    );
    const preview = await rpc.call('sources.previewHistory', {
      sourceId: saved.source.id,
      keepLatest: 1
    });

    expect(preview.candidates.map((item) => item.snapshotId)).toStrictEqual([first, second]);
    expect(preview.blockedSnapshotIds).toStrictEqual([first, second]);
    assert.ok(
      (await rpc.call('sources.previewDeletion', { id: saved.source.id })).blockedBy.includes(
        'exact_inputs'
      )
    );
    await expect(
      rpc.call('sources.retireHistory', {
        sourceId: saved.source.id,
        keepLatest: 1,
        token: preview.token
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    assert.throws(() =>
      db.orm.run(sql`DELETE FROM source_extraction_revisions WHERE snapshot_id=${second}`)
    );
    const deletion = await rpc.call('pages.previewDeletion', { id: copy.id });

    await rpc.call('pages.delete', { pageId: copy.id, token: deletion.token });
    db.exec('DELETE FROM notes WHERE id=1');
    await expect(
      rpc.call('sources.retireHistory', {
        sourceId: saved.source.id,
        keepLatest: 1,
        token: preview.token
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    const fresh = await rpc.call('sources.previewHistory', {
      sourceId: saved.source.id,
      keepLatest: 1
    });

    expect(fresh.blockedSnapshotIds).toStrictEqual([]);
    await rpc.call('sources.retireHistory', {
      sourceId: saved.source.id,
      keepLatest: 1,
      token: fresh.token
    });
    expect(
      (
        await rpc.call('sources.extractions', {
          sourceId: saved.source.id,
          limit: 10
        })
      ).items.map((item) => item.snapshotId)
    ).toStrictEqual(saved.snapshots.slice(2));
    expect(
      (await rpc.call('sources.exportRevision', { sourceId: saved.source.id, revision: 1n })).bytes
    ).toStrictEqual(saved.bytes);
    expect(db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);

test.server.stable(
  'source history preview fences new publication and rolls body removal back with its outbox',
  async ({ rpc, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const { db } = rpc.app.store;
    const saved = await rpc.app.nativeRuntime.runPromise(setup());
    const preview = await rpc.call('sources.previewHistory', {
      sourceId: saved.source.id,
      keepLatest: 1
    });
    const pending = await rpc.call('sources.requestSourceProcessing', {
      id: saved.source.id,
      expectedRevision: 1
    });

    await expect(
      rpc.call('sources.retireHistory', {
        sourceId: saved.source.id,
        keepLatest: 1,
        token: preview.token
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    const latest = await rpc.app.nativeRuntime.runPromise(
      transaction((tx) =>
        tx.store(SourceStore).publishSourceDocument({
          id: saved.source.id,
          expectedRevision: 1,
          requestId: pending.requestId!,
          document: document('Newest')
        })
      )
    );
    const fresh = await rpc.call('sources.previewHistory', {
      sourceId: saved.source.id,
      keepLatest: 1
    });
    const before = db.orm.all(sql`SELECT * FROM content_snapshots ORDER BY id`);

    db.exec(
      "CREATE TRIGGER reject_history_event BEFORE INSERT ON workflow_events WHEN NEW.type='SourceHistoryPruned' BEGIN SELECT RAISE(ABORT,'injected history failure'); END"
    );
    await expect(
      rpc.call('sources.retireHistory', {
        sourceId: saved.source.id,
        keepLatest: 1,
        token: fresh.token
      })
    ).rejects.toBeDefined();
    expect(db.orm.all(sql`SELECT * FROM content_snapshots ORDER BY id`)).toStrictEqual(before);
    assert.strictEqual(
      (await rpc.call('sources.extractions', { sourceId: saved.source.id, limit: 10 })).items
        .length,
      4
    );
    db.exec('DROP TRIGGER reject_history_event');
    const retired = await rpc.call('sources.retireHistory', {
      sourceId: saved.source.id,
      keepLatest: 1,
      token: fresh.token
    });

    assert.strictEqual(retired.candidates.length, 3);
    assert.strictEqual(
      (await rpc.call('sources.currentExtraction', { id: saved.source.id }))?.snapshotId,
      latest.documentId
    );
    expect(
      (await rpc.call('sources.exportRevision', { sourceId: saved.source.id, revision: 1n })).bytes
    ).toStrictEqual(saved.bytes);
    assert.strictEqual(
      (await rpc.call('sources.previewHistory', { sourceId: saved.source.id, keepLatest: 1 }))
        .candidates.length,
      0
    );
    assert.strictEqual(
      db.orm.get(sql`SELECT count(*) n FROM workflow_events WHERE type='SourceHistoryPruned'`)?.n,
      1n
    );
    expect(db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);

test.server.stable(
  'deletes only the selected attachment extraction through the history boundary',
  async ({ rpc, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const { db } = rpc.app.store;
    const saved = await rpc.app.nativeRuntime.runPromise(setup());
    const [first, second, current] = saved.snapshots;

    assert.ok(first && second && current);
    const input = { sourceId: saved.source.id, keepLatest: 1, snapshotId: second };
    const preview = await rpc.call('sources.previewHistory', input);

    expect(preview.candidates.map((item) => item.snapshotId)).toEqual([second]);
    await rpc.call('sources.retireHistory', { ...input, token: preview.token });
    const history = await rpc.call('sources.extractions', {
      sourceId: saved.source.id,
      limit: 100
    });

    expect(history.items.map((item) => item.snapshotId)).toEqual([current, first]);
    expect(
      (await rpc.call('sources.previewHistory', { ...input, snapshotId: current })).candidates
    ).toEqual([]);
    expect(db.orm.all(sql`PRAGMA foreign_key_check`)).toEqual([]);
  }
);
