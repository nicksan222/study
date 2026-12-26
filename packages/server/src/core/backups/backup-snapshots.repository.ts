import { Injectable } from '@nestjs/common';

import { DatabaseService, SnapshotService } from '#core/database';
import type { RestoreFiles, Snapshot } from '#core/database';
import { MAX_BACKUP_BYTES } from '#system/api';

/** Snapshots of the live database, and the private files beside it. */
@Injectable()
export class BackupSnapshotsRepository {
  constructor(
    private readonly database: DatabaseService,
    private readonly snapshots: SnapshotService
  ) {}

  get files(): RestoreFiles {
    return this.snapshots.files(this.database.path);
  }

  /** Reads a copy of the live database as it is now. */
  current<T>(read: (snapshot: Snapshot) => T | Promise<T>): Promise<T> {
    return this.files.temporary('current', async (path) => {
      await this.copy(path);

      return this.snapshots.use(path, read);
    });
  }

  contentIdentity(): Promise<string> {
    return this.current((snapshot) => snapshot.contentIdentity());
  }

  /** Copies the live database to `path`; fails past the size a backup can have. */
  copy(path: string): Promise<void> {
    return this.database.copy(path, MAX_BACKUP_BYTES);
  }
}
