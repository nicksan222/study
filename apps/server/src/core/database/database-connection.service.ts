import { Inject, Injectable } from '@nestjs/common';
import type { OnApplicationShutdown } from '@nestjs/common';

import { activatePendingRestore } from '../backups/restore-activation.ts';
import { STUDY_OPTIONS } from '../config/study-options.ts';
import type { StudyOptions } from '../config/study-options.ts';
import { Db } from './db.ts';
import { OwnershipService } from './ownership.service.ts';
import type { DatabaseLease } from './ownership.service.ts';

/** Owns the live connection and its exclusive file lease for one Nest application. */
@Injectable()
export class DatabaseConnection implements OnApplicationShutdown {
  private opened?: { db: Db; lease: DatabaseLease };

  constructor(
    @Inject(STUDY_OPTIONS) private readonly options: StudyOptions,
    private readonly ownership: OwnershipService
  ) {}

  get db(): Db {
    if (!this.opened) throw new Error('Database connection is unavailable');

    return this.opened.db;
  }

  /** Called during module initialization, once Nest can run shutdown hooks on failure. */
  async open(): Promise<Db> {
    if (this.opened) return this.opened.db;

    const lease = await this.ownership.acquire(this.options.databasePath);

    try {
      // An accepted restore can replace the file while the lease is held and SQLite is closed.
      await activatePendingRestore(lease.path);
      const db = await Db.open(lease.path);

      this.opened = { db, lease };

      return db;
    } catch (error) {
      await lease.release();

      throw error;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    const opened = this.opened;

    if (!opened) return;

    this.opened = undefined;

    try {
      opened.db.close();
    } finally {
      await opened.lease.release();
    }
  }
}
