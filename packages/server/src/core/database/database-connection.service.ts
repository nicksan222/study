import { Inject, Injectable } from '@nestjs/common';
import type { OnApplicationShutdown } from '@nestjs/common';

import { activatePendingRestore } from '../backups/restore-activation.ts';
import { STUDY_OPTIONS } from '../config/study-options.ts';
import type { StudyOptions } from '../config/study-options.ts';
import { LiveDatabase } from './live-database.ts';
import { OwnershipService } from './ownership.service.ts';
import type { DatabaseLease } from './ownership.service.ts';
import { SqliteStrategy } from './sqlite-strategy.service.ts';

/** Owns the live connection and its exclusive file lease for one Nest application. */
@Injectable()
export class DatabaseConnection implements OnApplicationShutdown {
  private opened?: { db: LiveDatabase; lease: DatabaseLease; device?: Promise<LiveDatabase> };

  openDevice(): Promise<LiveDatabase> {
    if (!this.opened) throw new Error('Database connection is unavailable');

    const opened = this.opened;

    return (opened.device ??= LiveDatabase.openDevice(opened.db.path, this.driver).catch(
      (error: unknown) => {
        // Only a live handle is reusable. The next caller can retry a failed open.
        opened.device = undefined;

        throw error;
      }
    ));
  }

  constructor(
    @Inject(STUDY_OPTIONS) private readonly options: StudyOptions,
    private readonly ownership: OwnershipService,
    readonly driver: SqliteStrategy
  ) {}

  get db(): LiveDatabase {
    if (!this.opened) throw new Error('Database connection is unavailable');

    return this.opened.db;
  }

  /** Called during module initialization, once Nest can run shutdown hooks on failure. */
  async open(): Promise<LiveDatabase> {
    if (this.opened) return this.opened.db;

    const lease = await this.ownership.acquire(this.options.databasePath);

    try {
      // An accepted restore can replace the file while the lease is held and SQLite is closed.
      await activatePendingRestore(lease.path, this.driver);
      const db = await LiveDatabase.open(lease.path, this.driver);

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

    const db: LiveDatabase = opened.db;

    this.opened = undefined;

    try {
      try {
        const device = await opened.device;

        if (device) await device.close();
      } finally {
        await db.close();
      }
    } finally {
      await opened.lease.release();
    }
  }
}
