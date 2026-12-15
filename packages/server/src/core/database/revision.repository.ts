import { Injectable } from '@nestjs/common';

import type { DependencyScope } from '../../api/protocol.ts';
import type { DbTransaction } from './db.ts';
import { eq, gt, sql } from './index.ts';
import type { RevisionSnapshot } from './revision.types.ts';
import { reactiveGeneration } from './schema/reactive-revisions/reactive-generation.ts';
import { reactiveRevisions } from './schema/reactive-revisions/reactive-revisions.ts';

export type { RevisionSnapshot } from './revision.types.ts';

/** Persists live-query revision counters in the transaction that changes the data. */
@Injectable()
export class RevisionRepository {
  seed(db: DbTransaction): void {
    db.orm
      .insert(reactiveGeneration)
      .values({ singleton: 1, generation: crypto.randomUUID() })
      .onConflictDoNothing()
      .run();
  }

  rotate(db: DbTransaction, generation: string): void {
    db.orm
      .update(reactiveGeneration)
      .set({ generation })
      .where(eq(reactiveGeneration.singleton, 1))
      .run();
    db.orm.delete(reactiveRevisions).where(gt(reactiveRevisions.revision, 0n)).run();
  }

  advance(db: DbTransaction, changes: readonly DependencyScope[]): void {
    for (const scope of new Set(changes))
      db.orm
        .insert(reactiveRevisions)
        .values({ scope, revision: 1n })
        .onConflictDoUpdate({
          target: reactiveRevisions.scope,
          set: { revision: sql`${reactiveRevisions.revision} + 1` }
        })
        .run();
  }

  read(db: DbTransaction): RevisionSnapshot {
    const row = db.orm
      .select({ generation: reactiveGeneration.generation })
      .from(reactiveGeneration)
      .where(eq(reactiveGeneration.singleton, 1))
      .get();

    if (!row) throw new Error('Revision generation is missing');

    const scopes: Partial<Record<DependencyScope, bigint>> = {};

    for (const { scope, revision } of db.orm.select().from(reactiveRevisions).all())
      scopes[scope] = revision;

    return { generation: row.generation, scopes };
  }

  totalChanges(db: DbTransaction): bigint {
    const row: { n: bigint } | undefined = db.orm.get(sql`SELECT total_changes() AS n`);

    if (!row) throw new Error('SQLite returned no total_changes() row');

    return row.n;
  }
}
