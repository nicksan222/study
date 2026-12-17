import { Module } from '@nestjs/common';

import { BackupSnapshotsRepository } from '../backups/backup-snapshots.repository.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import { DATABASE_STRATEGIES, DatabaseService } from './database.service.ts';
import { OwnershipService } from './ownership.service.ts';
import { RevisionRepository } from './revision.repository.ts';
import { databaseStrategies } from './strategies/database.strategy.ts';

@Module({
  providers: [
    OwnershipService,
    ChangeFeedService,
    DatabaseService,
    RevisionRepository,
    BackupSnapshotsRepository,
    { provide: DATABASE_STRATEGIES, useValue: databaseStrategies }
  ],
  exports: [DatabaseService, ChangeFeedService, BackupSnapshotsRepository]
})
export class DatabaseModule {}
