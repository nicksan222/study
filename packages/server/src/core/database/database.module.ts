import { Module } from '@nestjs/common';

import { BackupSnapshotsRepository } from '../backups/backup-snapshots.repository.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import { DatabaseService } from './database.service.ts';
import { LibrarySqlite } from './library-sqlite.strategy.ts';
import { OwnershipService } from './ownership.service.ts';
import { RevisionRepository } from './revision.repository.ts';
import { SqliteStrategy } from './sqlite-driver.ts';

@Module({
  providers: [
    OwnershipService,
    { provide: SqliteStrategy, useClass: LibrarySqlite },
    ChangeFeedService,
    DatabaseService,
    RevisionRepository,
    BackupSnapshotsRepository
  ],
  exports: [DatabaseService, ChangeFeedService, BackupSnapshotsRepository]
})
export class DatabaseModule {}
