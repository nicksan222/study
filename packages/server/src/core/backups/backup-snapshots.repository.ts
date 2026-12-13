import { Injectable } from '@nestjs/common';

import { MAX_BACKUP_BYTES } from '../../system/entities/backup.entity.ts';
import { DatabaseConnection } from '../database/database-connection.service.ts';
import { temporaryDirectory } from '../database/files.ts';
import { exportSnapshot } from '../database/live-snapshot.ts';
import { snapshotIdentity } from './backup-snapshots.store.ts';

/** Snapshot operations on the live database. */
@Injectable()
export class BackupSnapshotsRepository {
  constructor(private readonly connection: DatabaseConnection) {}

  get path(): string {
    return this.connection.db.path;
  }

  async current<T>(read: (path: string) => Promise<T>): Promise<T> {
    await using directory = await temporaryDirectory('study-current-');
    const path = directory.path + '/current.sqlite';

    await this.copy(path, MAX_BACKUP_BYTES);

    return await read(path);
  }

  contentIdentity(): Promise<string> {
    return this.current(snapshotIdentity);
  }

  /** Copies the live database to `path`; fails past `maximumBytes`. */
  copy(path: string, maximumBytes: number): Promise<void> {
    return exportSnapshot(this.connection.db, path, maximumBytes);
  }
}
