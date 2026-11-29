/** @file Verifies which retained database records prevent backup restoration. */

import { sql } from '@study/db';
import { Database, ServerContext, transaction } from '@study/server';
import { test } from '@study/testing';
import { Effect } from 'effect';

import { backupRestoreBlocked, backupScope } from './backups.ts';

test.server.stable(
  'backup scope counts durable deletion barriers without live content',
  async ({ databases, expect }) => {
    const location = await databases();
    const context = new ServerContext(await location.open());
    const readScope = () =>
      Effect.runPromise(
        transaction(backupScope).pipe(Effect.provideService(Database, { store: context }))
      );

    try {
      const empty = await readScope();

      expect(empty.tombstones).toBe(0);
      expect(backupRestoreBlocked(empty)).toBe(false);
      expect(backupRestoreBlocked({ ...empty, historyPrunes: 1 })).toBe(true);

      context.db.orm.run(
        sql`INSERT INTO note_deletions (note_id, operation_id, status, created_at, completed_at) VALUES (99, 'deleted-note', 'completed', 1, 2)`
      );
      const retained = await readScope();

      expect(retained.notes).toBe(0);
      expect(retained.tombstones).toBe(1);
      expect(backupRestoreBlocked(retained)).toBe(true);
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
