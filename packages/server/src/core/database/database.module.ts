import { Module } from '@nestjs/common';

import { BackupSnapshotsRepository } from '../backups/backup-snapshots.repository.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import { DatabaseService } from './database.service.ts';
import { LocalSqlite, SqliteStrategy } from './live-database.ts';
import { OwnershipService } from './ownership.service.ts';
import { RevisionRepository } from './revision.repository.ts';

@Module({
  providers: [
    OwnershipService,
    { provide: SqliteStrategy, useClass: LocalSqlite },
    ChangeFeedService,
    DatabaseService,
    RevisionRepository,
    BackupSnapshotsRepository
  ],
  exports: [DatabaseService, ChangeFeedService, BackupSnapshotsRepository]
})
export class DatabaseModule {}
