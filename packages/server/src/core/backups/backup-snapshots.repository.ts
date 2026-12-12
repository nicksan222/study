import { Injectable } from '@nestjs/common';

import { DatabaseConnection } from '../database/database-connection.service.ts';
import { snapshotTransaction } from './backup-snapshots.store.ts';
import type { SnapshotTransaction } from './backup-snapshots.store.ts';

/** Snapshot operations on the live database. */
@Injectable()
export class BackupSnapshotsRepository {
  constructor(private readonly connection: DatabaseConnection) {}

  get path(): string {
    return this.connection.db.path;
  }

  contentIdentity(): string {
    return this.connection.db.contentIdentity();
  }

  /** Copies the live database to `path`; fails past `maximumBytes`. */
  async copy(path: string, maximumBytes: number): Promise<void> {
    await this.connection.db.snapshot(path, maximumBytes);
  }

  /** One consistent image of the live database; fails past `maximumBytes`. */
  serialize(maximumBytes: number): Uint8Array {
    return this.connection.db.serialize(maximumBytes);
  }

  read<T>(work: (tx: SnapshotTransaction) => T): T {
    return this.connection.db.transaction((tx) => work(snapshotTransaction(tx)));
  }
}
