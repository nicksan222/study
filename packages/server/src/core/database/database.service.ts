import { Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';

import { allDependencies } from '../../api/protocol.ts';
import type { DependencyScope } from '../../api/protocol.ts';
import { appliedRestoreGeneration } from '../backups/restore-activation.ts';
import { ChangeFeedService, changedRevisionScopes } from './change-feed.service.ts';
import { DatabaseConnection } from './database-connection.service.ts';
import type { Tracking, Transaction, TransactionWork } from './database.types.ts';
import type { LiveDatabase } from './live-database.ts';
import type { LiveTransaction } from './live-database.ts';
import { RevisionRepository } from './revision.repository.ts';
import type { RevisionSnapshot } from './revision.repository.ts';
import type { Destination } from './sqlite-strategy.service.ts';

export { ReplicaValidationError, SyncPausedError } from './sqlite-strategy.service.ts';
export type { Transaction } from './database.types.ts';

/** Domain writes and revisions commit together. Listeners only see committed changes. */
@Injectable()
export class DatabaseService implements OnModuleInit {
  private peerGeneration?: string;

  constructor(
    private readonly connection: DatabaseConnection,
    private readonly feed: ChangeFeedService,
    private readonly revisionRepository: RevisionRepository
  ) {}

  async onModuleInit(): Promise<void> {
    const db = await this.connection.open();

    await db.transaction((tx) => this.revisionRepository.seed(tx));
    const restored = await this.appliedRestoreGeneration();

    if (restored !== undefined) await this.rotateRevisionGeneration(restored);
  }

  async transaction<T>(changes: readonly DependencyScope[], work: TransactionWork<T>): Promise<T> {
    const { result, changed } = await this.connection.db.transaction(async (db) => {
      const before = await this.revisionRepository.read(db);
      const result = await runTracked(
        db,
        changes,
        work,
        { rolledBackChanges: 0n },
        this.revisionRepository
      );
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
    return this.connection.db.transaction(async (db) => {
      const value = await work(capability(db, { rolledBackChanges: 0n }, this.revisionRepository));

      return { value, revisions: await this.visibleRevisions(db) };
    });
  }

  revisions(): Promise<RevisionSnapshot> {
    return this.connection.db.transaction((tx) => this.visibleRevisions(tx));
  }

  private async visibleRevisions(tx: LiveTransaction): Promise<RevisionSnapshot> {
    const snapshot = await this.revisionRepository.read(tx);

    return this.peerGeneration ? { ...snapshot, generation: this.peerGeneration } : snapshot;
  }

  appliedRestoreGeneration(): Promise<string | undefined> {
    return appliedRestoreGeneration(this.connection.db.path);
  }

  openDevice(): Promise<LiveDatabase> {
    return this.connection.openDevice();
  }

  get supportsSync(): boolean {
    return this.connection.db.supportsSync;
  }

  async sync(remote: Destination): Promise<void> {
    if (!(await this.connection.db.sync(remote))) return;

    // Equal counters can hide peer edits. Persisting a rotation here would
    // cause peers to keep sending each other new generations indefinitely.
    this.peerGeneration = crypto.randomUUID();
    this.feed.publish(allDependencies);
  }

  /** Notify clients after a change to device-only state outside the library. */
  async invalidate(changes: readonly DependencyScope[]): Promise<void> {
    await this.connection.db.transaction((tx) => this.revisionRepository.advance(tx, changes));
    this.feed.publish(changes);
  }

  /** Restore changes identity even if the restored counters equal values already observed. */
  async rotateRevisionGeneration(generation: string = crypto.randomUUID()): Promise<void> {
    const changed = await this.connection.db.transaction(async (tx) => {
      if ((await this.revisionRepository.read(tx)).generation === generation) return false;

      await this.revisionRepository.rotate(tx, generation);

      return true;
    });

    if (changed) this.feed.publish(allDependencies);
  }
}

async function runTracked<T>(
  db: LiveTransaction,
  changes: readonly DependencyScope[],
  work: TransactionWork<T>,
  tracking: Tracking,
  revisions: RevisionRepository
): Promise<T> {
  const before = await revisions.totalChanges(db);
  const ignoredBefore = tracking.rolledBackChanges;

  try {
    const result = await work(capability(db, tracking, revisions));

    // total_changes includes rolled-back savepoints. Exclude them before deciding whether
    // this transaction changed persistent state.
    if ((await revisions.totalChanges(db)) - before > tracking.rolledBackChanges - ignoredBefore)
      await revisions.advance(db, changes);

    return result;
  } catch (error) {
    tracking.rolledBackChanges = ignoredBefore + (await revisions.totalChanges(db)) - before;

    throw error;
  }
}

function capability(
  db: LiveTransaction,
  tracking: Tracking,
  revisions: RevisionRepository
): Transaction {
  return {
    get orm() {
      return db.orm;
    },
    transaction: (changes, work) =>
      db.transaction((nested) => runTracked(nested, changes, work, tracking, revisions))
  };
}
