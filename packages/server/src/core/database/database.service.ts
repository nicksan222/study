import { Inject, Injectable } from '@nestjs/common';
import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';

import { allDependencies } from '../../api/protocol.ts';
import type { DependencyScope } from '../../api/protocol.ts';
import { activatePendingRestore, appliedRestoreGeneration } from '../backups/restore-activation.ts';
import { STUDY_OPTIONS } from '../config/study-options.ts';
import type { StudyOptions } from '../config/study-options.ts';
import { ChangeFeedService, changedRevisionScopes } from './change-feed.service.ts';
import type { Tracking, Transaction, TransactionWork } from './database.types.ts';
import { LiveDatabase, SqliteStrategy } from './live-database.ts';
import type { LiveTransaction } from './live-database.ts';
import { OwnershipService } from './ownership.service.ts';
import type { DatabaseLease } from './ownership.service.ts';
import { RevisionRepository } from './revision.repository.ts';
import type { RevisionSnapshot } from './revision.repository.ts';

export type { RevisionSnapshot } from './revision.repository.ts';

export type { Transaction, TransactionWork } from './database.types.ts';

/**
 * The one library connection, whichever driver serves it. Operations run one at a time. Every
 * successful transaction that writes advances the revision of each scope it names in the same
 * commit; hints are published only after the outer commit.
 */
@Injectable()
export class DatabaseService implements OnModuleInit, OnApplicationShutdown {
  private opened?: { db: LiveDatabase; lease: DatabaseLease };

  constructor(
    @Inject(STUDY_OPTIONS) private readonly options: StudyOptions,
    private readonly ownership: OwnershipService,
    private readonly driver: SqliteStrategy,
    private readonly feed: ChangeFeedService,
    private readonly revisionRepository: RevisionRepository
  ) {}

  private get db(): LiveDatabase {
    if (!this.opened) throw new Error('Database connection is unavailable');

    return this.opened.db;
  }

  /** The library file this application holds the lease on. */
  get path(): string {
    return this.db.path;
  }

  /** A restored file carries counters a client may already have seen; its token fences them. */
  async onModuleInit(): Promise<void> {
    const lease = await this.ownership.acquire(this.options.databasePath);

    try {
      // An accepted restore can replace the file while the lease is held and SQLite is closed.
      await activatePendingRestore(lease.path);
      this.opened = { db: await LiveDatabase.open(lease.path, this.driver), lease };
    } catch (error) {
      await lease.release();

      throw error;
    }

    await this.db.transaction((tx) => this.revisionRepository.seed(tx));
    const restored = await appliedRestoreGeneration(this.path);

    if (restored !== undefined) await this.rotateRevisionGeneration(restored);
  }

  async onApplicationShutdown(): Promise<void> {
    if (!this.opened) return;

    const { db, lease } = this.opened;

    this.opened = undefined;

    try {
      await db.close();
    } finally {
      await lease.release();
    }
  }

  /** Writes a compact, self-contained copy of the committed library; fails past `maximumBytes`. */
  copy(path: string, maximumBytes: number): Promise<void> {
    return this.db.copy(path, maximumBytes);
  }

  async transaction<T>(changes: readonly DependencyScope[], work: TransactionWork<T>): Promise<T> {
    const { result, changed } = await this.db.transaction(async (db) => {
      const before = await this.revisionRepository.read(db);
      const result = await this.runTracked(db, changes, work, { rolledBackChanges: 0n });
      const after = await this.revisionRepository.read(db);

      return { result, changed: changedRevisionScopes(before, after) };
    });

    if (changed.length > 0) this.feed.publish(changed);

    return result;
  }

  read<T>(work: TransactionWork<T>): Promise<T> {
    return this.transaction([], work);
  }

  /** A consistent read and its revisions share one SQLite snapshot. */
  snapshot<T>(work: TransactionWork<T>): Promise<{
    readonly value: T;
    readonly revisions: RevisionSnapshot;
  }> {
    return this.db.transaction(async (db) => {
      const value = await work(this.capability(db, { rolledBackChanges: 0n }));

      return { value, revisions: await this.revisionRepository.read(db) };
    });
  }

  revisions(): Promise<RevisionSnapshot> {
    return this.db.transaction((tx) => this.revisionRepository.read(tx));
  }

  /** Restore changes identity even if the restored counters equal values already observed. */
  async rotateRevisionGeneration(generation: string = crypto.randomUUID()): Promise<void> {
    const changed = await this.db.transaction(async (tx) => {
      if ((await this.revisionRepository.read(tx)).generation === generation) return false;

      await this.revisionRepository.rotate(tx, generation);

      return true;
    });

    if (changed) this.feed.publish(allDependencies);
  }

  private async runTracked<T>(
    db: LiveTransaction,
    changes: readonly DependencyScope[],
    work: TransactionWork<T>,
    tracking: Tracking
  ): Promise<T> {
    const before = await this.revisionRepository.totalChanges(db);
    const ignoredBefore = tracking.rolledBackChanges;

    try {
      const result = await work(this.capability(db, tracking));

      // total_changes includes rolled-back savepoints; exclude them before deciding whether this
      // transaction changed persistent state.
      if (
        (await this.revisionRepository.totalChanges(db)) - before >
        tracking.rolledBackChanges - ignoredBefore
      )
        await this.revisionRepository.advance(db, changes);

      return result;
    } catch (error) {
      tracking.rolledBackChanges =
        ignoredBefore + (await this.revisionRepository.totalChanges(db)) - before;

      throw error;
    }
  }

  private capability(db: LiveTransaction, tracking: Tracking): Transaction {
    return {
      get orm() {
        return db.orm;
      },
      transaction: (changes, work) =>
        db.transaction((nested) => this.runTracked(nested, changes, work, tracking))
    };
  }
}
