import { Module } from '@nestjs/common';

import { ChangeFeedService } from './change-feed.service.ts';
import { DatabaseService } from './database.service.ts';
import { RestoreActivation } from './restore-activation.ts';
import { RevisionRepository } from './revision.repository.ts';

/** The host module provides `DatabaseStrategy`, `OwnershipService` and `SnapshotStore`. */
@Module({
  providers: [ChangeFeedService, DatabaseService, RestoreActivation, RevisionRepository],
  exports: [DatabaseService, ChangeFeedService]
})
export class DatabaseModule {}
