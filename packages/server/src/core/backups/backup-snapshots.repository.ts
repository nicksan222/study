import { Injectable } from '@nestjs/common';

import { DatabaseService, SnapshotService } from '#core/database';
import type { RestoreFiles, Snapshot } from '#core/database';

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

  /**
   * Copies the live database to `path`, whatever its size: a backup is measured when it is saved,
   * after its participants removed what stays on this device.
   */
  copy(path: string): Promise<void> {
    return this.database.copy(path, Number.POSITIVE_INFINITY);
  }
}
