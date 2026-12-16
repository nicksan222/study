import { Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';

import { allDependencies } from '../../api/protocol.ts';
import type { DependencyScope } from '../../api/protocol.ts';
import { appliedRestoreGeneration } from '../backups/restore-activation.ts';
import { ChangeFeedService, changedRevisionScopes } from './change-feed.service.ts';
import { DatabaseConnection } from './database-connection.service.ts';
import type { Tracking, Transaction, TransactionWork } from './database.types.ts';
import type { LiveDatabase, LiveTransaction } from './live-database.ts';
import { RevisionRepository } from './revision.repository.ts';
import type { RevisionSnapshot } from './revision.repository.ts';

export type { Transaction, TransactionWork } from './database.types.ts';
export type { RevisionSnapshot } from './revision.repository.ts';

/**
 * The one library connection. Operations run one at a time. Every successful transaction that
 * writes advances the revision of each scope it names in the same commit; hints are published
 * only after the outer commit.
 */
@Injectable()
export class DatabaseService implements OnModuleInit {
  constructor(
    private readonly connection: DatabaseConnection,
    private readonly feed: ChangeFeedService,
    private readonly revisionRepository: RevisionRepository
  ) {}

  private get db(): LiveDatabase {
    return this.connection.db;
  }

  /** A restored file carries counters a client may already have seen; its token fences them. */
  async onModuleInit(): Promise<void> {
    const db = await this.connection.open();

    await db.transaction((tx) => this.revisionRepository.seed(tx));
    const restored = await appliedRestoreGeneration(db.path);

    if (restored !== undefined) await this.rotateRevisionGeneration(restored);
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
