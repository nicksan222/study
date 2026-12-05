import { Injectable } from '@nestjs/common';
import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { allDependencies } from '@study/contracts';
import type { DependencyScope } from '@study/contracts';
import { Db } from '@study/db';
import type { DbTransaction } from '@study/db';

import { appliedRestoreGeneration } from '../backups/restore-activation.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import { DatabaseLeaseHolder } from './database-lease.ts';
import { RevisionRepository } from './revision.repository.ts';
import type { RevisionSnapshot } from './revision.repository.ts';

export type { RevisionSnapshot } from './revision.repository.ts';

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
    private readonly feed: ChangeFeedService,
    private readonly revisionRepository: RevisionRepository
  ) {}

  /** A restored file carries counters a client may already have seen; its token fences them. */
  async onModuleInit(): Promise<void> {
    this.db.transaction((tx) => this.revisionRepository.seed(tx));
    const restored = await appliedRestoreGeneration(this.lease.path);

    if (restored !== undefined) this.rotateRevisionGeneration(restored);
  }

  transaction<T>(changes: readonly DependencyScope[], work: (tx: Transaction) => T): T {
    const before = this.revisions();
    const result = this.db.transaction((db) =>
      runTracked(db, changes, work, this.tracking, this.revisionRepository)
    );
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
      const value = assertSynchronous(work(capability(db, this.tracking, this.revisionRepository)));

      return { value, revisions: this.revisionRepository.read(db) };
    });
  }

  revisions(): RevisionSnapshot {
    return this.db.transaction((tx) => this.revisionRepository.read(tx));
  }

  /** Restore changes identity even if the restored counters equal values already observed. */
  rotateRevisionGeneration(generation: string = crypto.randomUUID()): void {
    if (this.revisions().generation === generation) return;

    this.db.transaction((tx) => this.revisionRepository.rotate(tx, generation));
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

function changedScopes(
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

function runTracked<T>(
  db: DbTransaction,
  changes: readonly DependencyScope[],
  work: (tx: Transaction) => T,
  tracking: Tracking,
  revisions: RevisionRepository
): T {
  if (Object.prototype.toString.call(work) === '[object AsyncFunction]')
    throw new TypeError('transaction callback must be synchronous');

  const before = revisions.totalChanges(db);
  const ignoredBefore = tracking.rolledBackChanges;

  try {
    const result = assertSynchronous(work(capability(db, tracking, revisions)));

    // total_changes includes rolled-back savepoints; exclude them before deciding whether this
    // transaction changed persistent state.
    if (revisions.totalChanges(db) - before > tracking.rolledBackChanges - ignoredBefore)
      revisions.advance(db, changes);

    return result;
  } catch (error) {
    tracking.rolledBackChanges +=
      revisions.totalChanges(db) - before - (tracking.rolledBackChanges - ignoredBefore);

    throw error;
  }
}

function capability(
  db: DbTransaction,
  tracking: Tracking,
  revisions: RevisionRepository
): Transaction {
  return {
    get orm() {
      return db.orm;
    },
    exec: (statement) => db.exec(statement),
    transaction: (changes, work) =>
      db.transaction((nested) => runTracked(nested, changes, work, tracking, revisions))
  };
}
