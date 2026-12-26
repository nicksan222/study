import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';

import { ChangeFeedService } from './change-feed.service.ts';
import { DatabaseService } from './database.service.ts';
import { RestoreActivation } from './restore-activation.ts';
import { RevisionRepository } from './revision.repository.ts';
import { SnapshotService } from './snapshot.service.ts';

/**
 * The host module provides `DatabaseStrategy` and `OwnershipService`, and lists its
 * `@SnapshotHost()` strategy.
 */
@Module({
  imports: [DiscoveryModule],
  providers: [
    ChangeFeedService,
    DatabaseService,
    RestoreActivation,
    RevisionRepository,
    SnapshotService
  ],
  exports: [DatabaseService, ChangeFeedService, SnapshotService]
})
export class DatabaseModule {}
