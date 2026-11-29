import { sql } from '@study/db';
import { Database, ServerContext } from '@study/server';
import { test } from '@study/testing';
import { Effect } from 'effect';

import { Pages } from '#server/features/pages/index';
import { deletionDocument } from '#testing/material-deletion';

test.server.stable(
  'history pagination follows logical numbers when exact version IDs have a different order',
  async ({ databases, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());

    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const docs = yield* Pages;
          const owner = yield* docs.create({
            createKey: 'logical-order',
            title: 'Authored',
            document: deletionDocument('Original'),
            inputs: [],
            citations: []
          });

          assert.ok(owner.version);
          // Late imported histories can have IDs in a different order from logical numbers.
          // Create valid draft snapshots without changing any published version or SQL guard.

          for (const [id, number] of [
            [100n, 2n],
            [50n, 3n]
          ]) {
            const snapshot = context.db.orm.get<{ id: bigint }>(
              sql`INSERT INTO content_snapshots(extractor_version,meta,created_at) SELECT extractor_version,meta,created_at FROM content_snapshots WHERE id=${owner.version.snapshotId} RETURNING id`
            )!;

            context.db.orm.run(
              sql`INSERT INTO blocks(document_id,ordinal,kind,editing_id,content,text,anchor) SELECT ${snapshot.id},ordinal,kind,editing_id,content,text,anchor FROM blocks WHERE document_id=${owner.version.snapshotId}`
            );
            context.db.orm.run(
              sql`INSERT INTO page_versions(id,page_id,number,content_snapshot_id,created_at) VALUES(${id},${owner.id},${number},${snapshot.id},1)`
            );
          }

          const first = yield* docs.versions({ pageId: owner.id, limit: 1 });

          assert.strictEqual(first.items[0]?.number, 3n);
          assert.strictEqual(first.items[0]?.id, 50n);
          assert.strictEqual(first.nextCursor, 50n);
          const second = yield* docs.versions({
            pageId: owner.id,
            limit: 1,
            cursor: first.nextCursor!
          });

          assert.strictEqual(second.items[0]?.number, 2n);
          assert.strictEqual(second.items[0]?.id, 100n);
          const last = yield* docs.versions({
            pageId: owner.id,
            limit: 1,
            cursor: second.nextCursor!
          });

          assert.strictEqual(last.items[0]?.id, owner.version.id);
          assert.ok(last.nextCursor === null);
        }).pipe(Effect.provide(Pages.layer), Effect.provideService(Database, { store: context }))
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
