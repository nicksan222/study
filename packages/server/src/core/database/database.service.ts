import { Inject, Injectable } from '@nestjs/common';
import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';

import { allDependencies } from '#api/protocol';
import type { DependencyScope } from '#api/protocol';
import { STUDY_OPTIONS } from '#core/config';
import type { StudyOptions } from '#core/config';

import { ChangeFeedService, changedRevisionScopes } from './change-feed.service.ts';
import type { DatabaseLease, RevisionSnapshot, Work } from './database.types.ts';
import { OwnershipService } from './ownership.service.ts';
import { RestoreActivation } from './restore-activation.ts';
import { RevisionRepository } from './revision.repository.ts';
import type { DatabaseStrategy, Library, Transaction } from './strategies/database.strategy.ts';

export type { Transaction } from './strategies/database.strategy.ts';

/** Host port: the strategies that can open a library, in order of preference. */
export const DATABASE_STRATEGIES = Symbol('DATABASE_STRATEGIES');

/**
 * The one library connection, whichever strategy serves it. Work gets the plain Drizzle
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
    @Inject(DATABASE_STRATEGIES) private readonly strategies: readonly DatabaseStrategy[],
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
      const strategy = await this.select(lease.path);

      this.opened = { library: await strategy.open(lease.path), lease };
    } catch (error) {
      await lease.release();

      throw error;
    }

    try {
      await this.live((tx) => this.revisionRepository.seed(tx));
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

  /** Writes a compact, self-contained copy of the committed library; fails past `maximumBytes`. */
  copy(path: string, maximumBytes: number): Promise<void> {
    return this.exclusive((library) => library.copy(path, maximumBytes));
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

  /** Restore changes identity even if the restored counters equal values already observed. */
  async rotateRevisionGeneration(generation: string = crypto.randomUUID()): Promise<void> {
    const changed = await this.live(async (tx) => {
      if ((await this.revisionRepository.read(tx)).generation === generation) return false;

      await this.revisionRepository.rotate(tx, generation);

      return true;
    });

    if (changed) this.feed.publish(allDependencies);
  }

  private async select(path: string): Promise<DatabaseStrategy> {
    for (const strategy of this.strategies) if (await strategy.serves(path)) return strategy;

    throw new Error('No database strategy serves this library');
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
