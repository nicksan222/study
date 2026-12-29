import { Inject, Injectable } from '@nestjs/common';
import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { allDependencies } from '#api/protocol';
import type { DependencyScope } from '#api/protocol';
import { STUDY_OPTIONS } from '#core/config';
import type { StudyOptions } from '#core/config';

import { ChangeFeedService, changedRevisionScopes } from './change-feed.service.ts';
import type { DatabaseLease, RevisionSnapshot, Work } from './database.types.ts';
import { OwnershipService } from './ownership.service.ts';
import { RestoreActivation } from './restore-activation.ts';
import { RevisionRepository } from './revision.repository.ts';
import { DatabaseStrategy } from './strategies/database.strategy.ts';
import type { Library, LibraryDatabase, Transaction } from './strategies/database.strategy.ts';

export type { Transaction } from './strategies/database.strategy.ts';

/** The revision generation of a copy that left its device; see `forgetRevisions`. */
const COPIED_GENERATION = '00000000-0000-0000-0000-000000000000';

/**
 * The one library connection, served by the host's strategy. Work gets the plain Drizzle
 * transaction. Operations run one at a time, so a backup or shutdown cannot split a transaction.
 * A transaction that writes advances the revision of each scope it names in the same commit;
 * hints are published only after commit.
 */
@Injectable()
export class DatabaseService implements OnModuleInit, OnApplicationShutdown {
  private opened?: { library: Library; lease: DatabaseLease };
  private idle = Promise.resolve();

  constructor(
    @Inject(STUDY_OPTIONS) private readonly options: StudyOptions,
    private readonly ownership: OwnershipService,
    private readonly restore: RestoreActivation,
    private readonly strategy: DatabaseStrategy,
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
      await this.restore.activate(lease.path);
      this.opened = { library: await this.strategy.open(lease.path), lease };
    } catch (error) {
      await lease.release();

      throw error;
    }

    try {
      await this.live(async (tx) => {
        const created = await this.revisionRepository.seed(tx);

        if (created) await this.addSampleLibrary(tx);
      });
      const restored = await this.restore.appliedGeneration(this.path);

      if (restored !== undefined) await this.rotateRevisionGeneration(restored);
    } catch (error) {
      await this.onApplicationShutdown();

      throw error;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (!this.opened) return;

    const { library, lease } = this.opened;
    const idle = this.idle;

    this.opened = undefined;

    try {
      await idle;
      await library.close();
    } finally {
      await lease.release();
    }
  }

  /** Writes a self-contained copy of the committed library; fails past `maximumBytes`. */
  copy(path: string, maximumBytes: number): Promise<void> {
    return this.exclusive((library) => library.copy(path, maximumBytes));
  }

  /**
   * Runs `work` on the connection between operations and outside any transaction, for work that
   * manages the connection itself, such as a checkpoint followed by a pinned read of the file.
   */
  attached<T>(work: (orm: LibraryDatabase) => Promise<T>): Promise<T> {
    return this.exclusive(({ orm }) => work(orm));
  }

  async transaction<T>(changes: readonly DependencyScope[], work: Work<T>): Promise<T> {
    const { result, changed } = await this.live(async (db) => {
      const before = await this.revisionRepository.read(db);
      const written = await this.revisionRepository.totalChanges(db);
      const result = await work(db);

      if ((await this.revisionRepository.totalChanges(db)) > written)
        await this.revisionRepository.advance(db, changes);

      const after = await this.revisionRepository.read(db);

      return { result, changed: changedRevisionScopes(before, after) };
    });

    if (changed.length > 0) this.feed.publish(changed);

    return result;
  }

  /** Marks `scopes` changed by work that joined a caller's open transaction. */
  async changed(tx: Transaction, scopes: readonly DependencyScope[]): Promise<void> {
    await this.revisionRepository.advance(tx, scopes);
  }

  read<T>(work: Work<T>): Promise<T> {
    return this.transaction([], work);
  }

  /** A consistent read and its revisions share one SQLite snapshot. */
  snapshot<T>(work: Work<T>): Promise<{
    readonly value: T;
    readonly revisions: RevisionSnapshot;
  }> {
    return this.live(async (db) => {
      const value = await work(db);

      return { value, revisions: await this.revisionRepository.read(db) };
    });
  }

  revisions(): Promise<RevisionSnapshot> {
    return this.live((tx) => this.revisionRepository.read(tx));
  }

  /**
   * Clears the live-query counters in a copy of the library that leaves the device. They only
   * describe what this device's clients have seen, and the device that opens the copy rotates
   * them anyway, so equal content stays equal across devices.
   */
  forgetRevisions(tx: Transaction): Promise<void> {
    return this.revisionRepository.rotate(tx, COPIED_GENERATION);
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

  /** Commits with the first generation, so a library gets its sample content whole or not at all. */
  private async addSampleLibrary(tx: Transaction): Promise<void> {
    for (const statement of (await this.options.sampleLibrary?.()) ?? [])
      // oxlint-disable-next-line study/parameterized-sql -- the build recorded these whole statements; no request reaches them.
      await tx.run(sql.raw(statement));
  }

  private exclusive<T>(work: (library: Library) => Promise<T>): Promise<T> {
    const library = this.opened?.library;

    if (!library) return Promise.reject(new Error('Database connection is unavailable'));

    const result = this.idle.then(() => work(library));

    this.idle = result.then(
      () => {},
      () => {}
    );

    return result;
  }

  private live<T>(work: (tx: Transaction) => T | Promise<T>): Promise<T> {
    return this.exclusive(({ orm }) =>
      orm.transaction(async (tx) => work(tx), { behavior: 'immediate' })
    );
  }
}
