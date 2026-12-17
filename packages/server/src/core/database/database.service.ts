import { Inject, Injectable } from '@nestjs/common';
import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { allDependencies } from '../../api/protocol.ts';
import type { DependencyScope } from '../../api/protocol.ts';
import { activatePendingRestore, appliedRestoreGeneration } from '../backups/restore-activation.ts';
import { STUDY_OPTIONS } from '../config/study-options.ts';
import type { StudyOptions } from '../config/study-options.ts';
import { ChangeFeedService, changedRevisionScopes } from './change-feed.service.ts';
import type {
  DatabaseLease,
  RevisionSnapshot,
  Tracking,
  Transaction,
  TransactionWork
} from './database.types.ts';
import { OwnershipService } from './ownership.service.ts';
import { RevisionRepository } from './revision.repository.ts';
import { SqliteStrategy } from './sqlite-driver.ts';
import type { LocalDatabase, SqliteHandle, SyncRemote } from './sqlite-driver.ts';
import { inTransaction } from './transaction-scope.ts';
import type { LiveTransaction } from './transaction-scope.ts';

export type { Transaction, TransactionWork } from './database.types.ts';

/**
 * The one library connection, whichever driver serves it. Operations run one at a time, so a
 * backup, pull or shutdown cannot split a transaction. Every
 * successful transaction that writes advances the revision of each scope it names in the same
 * commit; hints are published only after the outer commit.
 */
@Injectable()
export class DatabaseService implements OnModuleInit, OnApplicationShutdown {
  private opened?: { handle: SqliteHandle; lease: DatabaseLease };
  private idle = Promise.resolve();

  constructor(
    @Inject(STUDY_OPTIONS) private readonly options: StudyOptions,
    private readonly ownership: OwnershipService,
    private readonly driver: SqliteStrategy,
    private readonly feed: ChangeFeedService,
    private readonly revisionRepository: RevisionRepository
  ) {}

  /** The library file this application holds the lease on. */
  get path(): string {
    if (!this.opened) throw new Error('Database connection is unavailable');

    return this.opened.lease.path;
  }

  /** A restored file carries counters a client may already have seen; its token fences them. */
  async onModuleInit(): Promise<void> {
    const lease = await this.ownership.acquire(this.options.databasePath);

    try {
      // An accepted restore can replace the file while the lease is held and SQLite is closed.
      await activatePendingRestore(lease.path);
      this.opened = { handle: await this.driver.open(lease.path), lease };
    } catch (error) {
      await lease.release();

      throw error;
    }

    await this.live((tx) => this.revisionRepository.seed(tx));
    const restored = await appliedRestoreGeneration(this.path);

    if (restored !== undefined) await this.rotateRevisionGeneration(restored);
  }

  async onApplicationShutdown(): Promise<void> {
    if (!this.opened) return;

    const { handle, lease } = this.opened;
    const idle = this.idle;

    this.opened = undefined;

    try {
      await idle;
      await handle.close();
    } finally {
      await lease.release();
    }
  }

  /** Writes a compact, self-contained copy of the committed library; fails past `maximumBytes`. */
  copy(path: string, maximumBytes: number): Promise<void> {
    return this.exclusive(async (orm) => {
      const pages = await orm.get<{ bytes: number | bigint }>(
        sql`SELECT page_count * page_size AS bytes FROM pragma_page_count(), pragma_page_size()`
      );

      if (Number(pages?.bytes ?? 0) > maximumBytes)
        throw new RangeError('Snapshot exceeds size bound');

      await Bun.file(path)
        .delete()
        .catch(() => {});
      await orm.run(sql`VACUUM INTO ${path}`);

      if (Bun.file(path).size > maximumBytes) {
        await Bun.file(path).delete();

        throw new RangeError('Snapshot exceeds size bound');
      }
    });
  }

  async transaction<T>(changes: readonly DependencyScope[], work: TransactionWork<T>): Promise<T> {
    const { result, changed } = await this.live(async (db) => {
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
    return this.live(async (db) => {
      const value = await work(this.capability(db, { rolledBackChanges: 0n }));

      return { value, revisions: await this.revisionRepository.read(db) };
    });
  }

  revisions(): Promise<RevisionSnapshot> {
    return this.live((tx) => this.revisionRepository.read(tx));
  }

  /** Restore changes identity even if the restored counters equal values already observed. */
  async rotateRevisionGeneration(generation: string = crypto.randomUUID()): Promise<void> {
    const changed = await this.live(async (tx) => {
      if ((await this.revisionRepository.read(tx)).generation === generation) return false;

      await this.revisionRepository.rotate(tx, generation);

      return true;
    });

    if (changed) this.feed.publish(allDependencies);
  }

  /** Opens the library again under the same lease, so the driver reflects a binding written since. */
  reopen(): Promise<void> {
    return this.exclusive(async () => {
      if (!this.opened) throw new Error('Database connection is unavailable');

      const { handle, lease } = this.opened;

      this.opened = undefined;
      await handle.close();
      this.opened = { handle: await this.driver.open(lease.path), lease };
    });
  }

  /**
   * Exchanges the library with `remote` and publishes the scopes the pulled changes touched.
   * False, without touching the network, when the library is not open on the sync engine.
   */
  async replicate(remote: SyncRemote): Promise<boolean> {
    const changed = await this.exclusive(async (orm) => {
      const replica = this.opened?.handle.replica;

      if (!replica) return undefined;

      const revisions = () =>
        orm.transaction((tx) => inTransaction(tx, (db) => this.revisionRepository.read(db)));
      const before = await revisions();

      await replica.exchange(remote);

      return changedRevisionScopes(before, await revisions());
    });

    if (changed?.length) this.feed.publish(changed);

    return changed !== undefined;
  }

  private exclusive<T>(work: (orm: LocalDatabase) => Promise<T>): Promise<T> {
    const handle = this.opened?.handle;

    if (!handle) return Promise.reject(new Error('Database connection is unavailable'));

    const result = this.idle.then(() => work(handle.orm));

    this.idle = result.then(
      () => {},
      () => {}
    );

    return result;
  }

  private live<T>(work: (tx: LiveTransaction) => T | Promise<T>): Promise<T> {
    return this.exclusive((orm) =>
      orm.transaction((tx) => inTransaction(tx, work), { behavior: 'immediate' })
    );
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
    const device = this.opened!.handle.device;

    return {
      get orm() {
        return db.orm;
      },
      device,
      transaction: (changes, work) =>
        db.transaction((nested) => this.runTracked(nested, changes, work, tracking))
    };
  }
}
