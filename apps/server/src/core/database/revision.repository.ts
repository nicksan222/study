import { Injectable } from '@nestjs/common';
import type { DependencyScope } from '@study/contracts';

import type { DbTransaction } from './db.ts';
import { sql } from './index.ts';

export interface RevisionSnapshot {
  readonly generation: string;
  readonly scopes: Readonly<Partial<Record<DependencyScope, bigint>>>;
}

/** Persists live-query revision counters in the transaction that changes the data. */
@Injectable()
export class RevisionRepository {
  seed(db: DbTransaction): void {
    db.orm.run(sql`INSERT INTO reactive_generation (singleton, generation)
      VALUES (1, ${crypto.randomUUID()}) ON CONFLICT DO NOTHING`);
  }

  rotate(db: DbTransaction, generation: string): void {
    db.orm.run(sql`UPDATE reactive_generation SET generation = ${generation} WHERE singleton = 1`);
    db.orm.run(sql`DELETE FROM reactive_revisions WHERE revision > 0`);
  }

  advance(db: DbTransaction, changes: readonly DependencyScope[]): void {
    for (const scope of new Set(changes))
      db.orm.run(sql`INSERT INTO reactive_revisions (scope, revision) VALUES (${scope}, 1)
        ON CONFLICT(scope) DO UPDATE SET revision = revision + 1`);
  }

  read(db: DbTransaction): RevisionSnapshot {
    const row = db.orm.get<{ generation: string }>(
      sql`SELECT generation FROM reactive_generation WHERE singleton = 1`
    );

    if (!row) throw new Error('Revision generation is missing');

    const scopes: Partial<Record<DependencyScope, bigint>> = {};

    for (const { scope, revision } of db.orm.all<{ scope: DependencyScope; revision: bigint }>(
      sql`SELECT scope, revision FROM reactive_revisions`
    ))
      scopes[scope] = revision;

    return { generation: row.generation, scopes };
  }

  totalChanges(db: DbTransaction): bigint {
    const row: { n: bigint } | undefined = db.orm.get(sql`SELECT total_changes() AS n`);

    if (!row) throw new Error('SQLite returned no total_changes() row');

    return row.n;
  }
}
