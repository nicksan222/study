import { Module } from '@nestjs/common';

import { ChangeFeedService } from './change-feed.service.ts';
import { DatabaseService } from './database.service.ts';
import { RevisionRepository } from './revision.repository.ts';

/** The host module provides `DATABASE_STRATEGIES`, `OwnershipService` and `RestoreActivation`. */
@Module({
  providers: [ChangeFeedService, DatabaseService, RevisionRepository],
  exports: [DatabaseService, ChangeFeedService]
})
export class DatabaseModule {}
