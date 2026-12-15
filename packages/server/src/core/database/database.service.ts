import { Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';

import { allDependencies } from '../../api/protocol.ts';
import type { DependencyScope } from '../../api/protocol.ts';
import { appliedRestoreGeneration } from '../backups/restore-activation.ts';
import { ChangeFeedService, changedRevisionScopes } from './change-feed.service.ts';
import { DatabaseConnection } from './database-connection.service.ts';
import type { Tracking, Transaction } from './database.types.ts';
import type { Db, DbTransaction } from './db.ts';
import { RevisionRepository } from './revision.repository.ts';
import type { RevisionSnapshot } from './revision.repository.ts';

export type { Transaction } from './database.types.ts';
export type { RevisionSnapshot } from './revision.repository.ts';

/**
 * The one SQLite connection. Every successful transaction that writes advances the revision of
 * each scope it names in the same commit; hints are published only after the outer commit.
 */
@Injectable()
export class DatabaseService implements OnModuleInit {
  private readonly tracking: Tracking = { rolledBackChanges: 0n };

  constructor(
    private readonly connection: DatabaseConnection,
    private readonly feed: ChangeFeedService,
    private readonly revisionRepository: RevisionRepository
  ) {}

  private get db(): Db {
    return this.connection.db;
  }

  /** A restored file carries counters a client may already have seen; its token fences them. */
  async onModuleInit(): Promise<void> {
    const db = await this.connection.open();

    db.transaction((tx) => this.revisionRepository.seed(tx));
    const restored = await appliedRestoreGeneration(db.path);

    if (restored !== undefined) this.rotateRevisionGeneration(restored);
  }

  transaction<T>(changes: readonly DependencyScope[], work: (tx: Transaction) => T): T {
    const before = this.revisions();
    const result = this.db.transaction((db) => this.runTracked(db, changes, work));
    const after = this.revisions();
    const changed = changedRevisionScopes(before, after);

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
      const value = this.synchronous(work(this.capability(db)));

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

  private runTracked<T>(
    db: DbTransaction,
    changes: readonly DependencyScope[],
    work: (tx: Transaction) => T
  ): T {
    if (Object.prototype.toString.call(work) === '[object AsyncFunction]')
      throw new TypeError('transaction callback must be synchronous');

    const before = this.revisionRepository.totalChanges(db);
    const ignoredBefore = this.tracking.rolledBackChanges;

    try {
      const result = this.synchronous(work(this.capability(db)));

      // total_changes includes rolled-back savepoints; exclude them before deciding whether this
      // transaction changed persistent state.
      if (
        this.revisionRepository.totalChanges(db) - before >
        this.tracking.rolledBackChanges - ignoredBefore
      )
        this.revisionRepository.advance(db, changes);

      return result;
    } catch (error) {
      this.tracking.rolledBackChanges +=
        this.revisionRepository.totalChanges(db) -
        before -
        (this.tracking.rolledBackChanges - ignoredBefore);

      throw error;
    }
  }

  private capability(db: DbTransaction): Transaction {
    return {
      get orm() {
        return db.orm;
      },
      transaction: (changes, work) =>
        db.transaction((nested) => this.runTracked(nested, changes, work))
    };
  }

  /** Throws when a transaction callback returned a thenable instead of its result. */
  private synchronous<T>(value: T): T {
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
}
