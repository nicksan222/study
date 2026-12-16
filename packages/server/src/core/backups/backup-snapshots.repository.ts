import { Injectable } from '@nestjs/common';

import { MAX_BACKUP_BYTES } from '../../system/entities/backup.entity.ts';
import { DatabaseService } from '../database/database.service.ts';
import { temporaryDirectory } from '../database/files.ts';
import { snapshotIdentity } from './backup-snapshots.store.ts';

/** Snapshot operations on the live database. */
@Injectable()
export class BackupSnapshotsRepository {
  constructor(private readonly database: DatabaseService) {}

  get path(): string {
    return this.database.path;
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
    return this.database.copy(path, maximumBytes);
  }
}
