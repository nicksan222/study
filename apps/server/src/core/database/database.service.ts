import { Injectable } from '@nestjs/common';
import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { allDependencies } from '@study/contracts';
import type { DependencyScope } from '@study/contracts';
import { sql } from '@study/db';
import { Db } from '@study/db';
import type { DbTransaction } from '@study/db';

import { appliedRestoreGeneration } from '../backups/restore-activation.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import { DatabaseLeaseHolder } from './database-lease.ts';

export interface RevisionSnapshot {
  readonly generation: string;
  readonly scopes: Readonly<Partial<Record<DependencyScope, bigint>>>;
}

/** A synchronous transaction capability; it expires when its callback returns. */
export interface Transaction {
  readonly orm: DbTransaction['orm'];
  exec(statement: string): void;
  /** A savepoint whose committed writes also advance `changes`. */
  transaction<T>(changes: readonly DependencyScope[], work: (tx: Transaction) => T): T;
}

type Tracking = { rolledBackChanges: bigint };

/**
 * The one SQLite connection. Every successful transaction that writes advances the revision of
 * each scope it names in the same commit; hints are published only after the outer commit.
 */
@Injectable()
export class DatabaseService implements OnModuleInit, OnApplicationShutdown {
  private readonly tracking: Tracking = { rolledBackChanges: 0n };

  constructor(
    private readonly db: Db,
    private readonly lease: DatabaseLeaseHolder,
    private readonly feed: ChangeFeedService
  ) {
    db.transaction((tx) => {
      tx.orm.run(sql`INSERT INTO reactive_generation (singleton, generation)
        VALUES (1, ${crypto.randomUUID()}) ON CONFLICT DO NOTHING`);
    });
  }

  /** A restored file carries counters a client may already have seen; its token fences them. */
  async onModuleInit(): Promise<void> {
    const restored = await appliedRestoreGeneration(this.lease.path);

    if (restored !== undefined) this.rotateRevisionGeneration(restored);
  }

  transaction<T>(changes: readonly DependencyScope[], work: (tx: Transaction) => T): T {
    const before = this.revisions();
    const result = this.db.transaction((db) => runTracked(db, changes, work, this.tracking));
    const after = this.revisions();
    const changed = changedScopes(before, after);

    if (changed.length > 0) this.feed.publish(changed);

    return result;
  }

  /** A read-only transaction. */
  read<T>(work: (tx: Transaction) => T): T {
    return this.transaction([], work);
  }

  /** A synchronous consistent read and its revisions share one SQLite snapshot. */
  snapshot<T>(work: (tx: Transaction) => T): {
    readonly value: T;
    readonly revisions: RevisionSnapshot;
  } {
    return this.db.transaction((db) => {
      const value = assertSynchronous(work(capability(db, this.tracking)));

      return { value, revisions: readRevisions(db) };
    });
  }

  revisions(): RevisionSnapshot {
    return this.db.transaction(readRevisions);
  }

  /** Restore changes identity even if the restored counters equal values already observed. */
  rotateRevisionGeneration(generation: string = crypto.randomUUID()): void {
    if (this.revisions().generation === generation) return;

    this.db.transaction((db) => {
      db.orm.run(
        sql`UPDATE reactive_generation SET generation = ${generation} WHERE singleton = 1`
      );
      db.orm.run(sql`DELETE FROM reactive_revisions WHERE revision > 0`);
    });
    this.feed.publish(allDependencies);
  }

  async onApplicationShutdown(): Promise<void> {
    this.feed.clear();

    try {
      this.db.close();
    } finally {
      await this.lease.release();
    }
  }
}

function readRevisions(db: DbTransaction): RevisionSnapshot {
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

export function changedScopes(
  before: RevisionSnapshot,
  after: RevisionSnapshot
): readonly DependencyScope[] {
  if (before.generation !== after.generation) return allDependencies;

  return allDependencies.filter((scope) => before.scopes[scope] !== after.scopes[scope]);
}

function assertSynchronous<T>(value: T): T {
  if (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    'then' in value &&
    typeof value.then === 'function'
  ) {
    if (value instanceof Promise) value.catch(() => {});

    throw new TypeError('transaction callback must be synchronous');
  }

  return value;
}

function totalChanges(db: DbTransaction): bigint {
  const row: { n: bigint } | undefined = db.orm.get(sql`SELECT total_changes() AS n`);

  if (!row) throw new Error('SQLite returned no total_changes() row');

  return row.n;
}

function runTracked<T>(
  db: DbTransaction,
  changes: readonly DependencyScope[],
  work: (tx: Transaction) => T,
  tracking: Tracking
): T {
  if (Object.prototype.toString.call(work) === '[object AsyncFunction]')
    throw new TypeError('transaction callback must be synchronous');

  const before = totalChanges(db);
  const ignoredBefore = tracking.rolledBackChanges;

  try {
    const result = assertSynchronous(work(capability(db, tracking)));

    // total_changes includes rolled-back savepoints; exclude them before deciding whether this
    // transaction changed persistent state.
    if (totalChanges(db) - before > tracking.rolledBackChanges - ignoredBefore)
      for (const scope of new Set(changes))
        db.orm.run(sql`INSERT INTO reactive_revisions (scope, revision) VALUES (${scope}, 1)
          ON CONFLICT (scope) DO UPDATE SET revision = revision + 1`);

    return result;
  } catch (error) {
    tracking.rolledBackChanges +=
      totalChanges(db) - before - (tracking.rolledBackChanges - ignoredBefore);

    throw error;
  }
}

function capability(db: DbTransaction, tracking: Tracking): Transaction {
  return {
    get orm() {
      return db.orm;
    },
    exec: (statement) => db.exec(statement),
    transaction: (changes, work) =>
      db.transaction((nested) => runTracked(nested, changes, work, tracking))
  };
}
