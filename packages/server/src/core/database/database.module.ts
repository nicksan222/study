import { Module } from '@nestjs/common';

import { BackupSnapshotsRepository } from '../backups/backup-snapshots.repository.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import { DatabaseService } from './database.service.ts';
import { DatabaseEnginesModule } from './engines/engines.module.ts';
import { OwnershipService } from './ownership.service.ts';
import { RevisionRepository } from './revision.repository.ts';

@Module({
  imports: [DatabaseEnginesModule],
  providers: [
    OwnershipService,
    ChangeFeedService,
    DatabaseService,
    RevisionRepository,
    BackupSnapshotsRepository
  ],
  exports: [DatabaseService, ChangeFeedService, BackupSnapshotsRepository]
})
export class DatabaseModule {}
