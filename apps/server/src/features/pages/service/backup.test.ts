import { content_snapshots, page_versions } from '@study/db';
import { Database, ServerContext, transaction } from '@study/server';
import { test } from '@study/testing';
import { Effect } from 'effect';

import { createInTransaction, validateBackup } from '#server/features/pages/index';
import { deletionDocument } from '#testing/material-deletion';

test.server.stable(
  'validates authored pages and rejects corrupt metadata on a retained draft',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const location = await databases();
    const context = new ServerContext(await location.open());
    const database = { store: context };

    try {
      const page = await Effect.runPromise(
        transaction((tx) =>
          createInTransaction(tx, {
            title: 'Authored page',
            createKey: 'authored-backup',
            document: deletionDocument('Authored content'),
            inputs: [],
            citations: []
          })
        ).pipe(Effect.provideService(Database, database))
      );

      assert.ok(page.version);

      const validate = transaction(validateBackup).pipe(Effect.provideService(Database, database));

      assert.strictEqual(await Effect.runPromise(validate), true);

      const snapshot = context.db.orm
        .insert(content_snapshots)
        .values({ meta: '{}', extractor_version: 1n, created_at: page.version.createdAt })
        .returning({ id: content_snapshots.id })
        .get();

      context.db.orm
        .insert(page_versions)
        .values({
          page_id: page.id,
          number: page.version.number + 1n,
          content_snapshot_id: snapshot.id,
          created_at: page.version.createdAt
        })
        .run();

      await expect(Effect.runPromise(validate)).rejects.toMatchObject({ kind: 'internal' });
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
