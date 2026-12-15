import { Module } from '@nestjs/common';

import { BackupSnapshotsRepository } from '../backups/backup-snapshots.repository.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import { DatabaseConnection } from './database-connection.service.ts';
import { DatabaseService } from './database.service.ts';
import { OwnershipService } from './ownership.service.ts';
import { RevisionRepository } from './revision.repository.ts';
import { SqliteStrategy } from './sqlite-strategy.service.ts';
import { Turso } from './turso.ts';

@Module({
  providers: [
    OwnershipService,
    { provide: SqliteStrategy, useClass: Turso },
    ChangeFeedService,
    DatabaseConnection,
    DatabaseService,
    RevisionRepository,
    BackupSnapshotsRepository
  ],
  exports: [DatabaseService, ChangeFeedService, BackupSnapshotsRepository]
})
export class DatabaseModule {}
