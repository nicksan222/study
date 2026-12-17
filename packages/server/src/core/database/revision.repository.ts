import { Injectable } from '@nestjs/common';

import type { DependencyScope } from '../../api/protocol.ts';
import type { RevisionSnapshot } from './database.types.ts';
import { eq, gt, sql } from './index.ts';
import { reactiveGeneration } from './schema/reactive-revisions/reactive-generation.ts';
import { reactiveRevisions } from './schema/reactive-revisions/reactive-revisions.ts';
import type { LibraryTransaction } from './strategies/database.strategy.ts';

/** Persists live-query revision counters in the transaction that changes the data. */
@Injectable()
export class RevisionRepository {
  async seed(db: LibraryTransaction): Promise<void> {
    await db
      .insert(reactiveGeneration)
      .values({ singleton: 1, generation: crypto.randomUUID() })
      .onConflictDoNothing()
      .run();
  }

  async rotate(db: LibraryTransaction, generation: string): Promise<void> {
    await db
      .update(reactiveGeneration)
      .set({ generation })
      .where(eq(reactiveGeneration.singleton, 1))
      .run();
    await db.delete(reactiveRevisions).where(gt(reactiveRevisions.revision, 0n)).run();
  }

  async advance(db: LibraryTransaction, changes: readonly DependencyScope[]): Promise<void> {
    for (const scope of new Set(changes))
      await db
        .insert(reactiveRevisions)
        .values({ scope, revision: 1n })
        .onConflictDoUpdate({
          target: reactiveRevisions.scope,
          set: { revision: sql`${reactiveRevisions.revision} + 1` }
        })
        .run();
  }

  async read(db: LibraryTransaction): Promise<RevisionSnapshot> {
    const row = await db
      .select({ generation: reactiveGeneration.generation })
      .from(reactiveGeneration)
      .where(eq(reactiveGeneration.singleton, 1))
      .get();

    if (!row) throw new Error('Revision generation is missing');

    const scopes: Partial<Record<DependencyScope, bigint>> = {};

    for (const { scope, revision } of await db.select().from(reactiveRevisions).all())
      scopes[scope] = revision;

    return { generation: row.generation, scopes };
  }

  async totalChanges(db: LibraryTransaction): Promise<bigint> {
    // Callers only ask whether the count moved; triggers write only after a statement writes.
    // oxlint-disable-next-line study/turso-compatible-sql -- Turso counts that statement write.
    const row: { n: bigint } | undefined = await db.get(sql`SELECT total_changes() AS n`);

    if (!row) throw new Error('SQLite returned no total_changes() row');

    return row.n;
  }
}
