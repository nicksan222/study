import { Module } from '@nestjs/common';

import { activatePendingRestore } from '../backups/restore-activation.ts';
import { STUDY_OPTIONS } from '../config/study-options.ts';
import type { StudyOptions } from '../config/study-options.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import { DatabaseLeaseHolder } from './database-lease.ts';
import { DatabaseService } from './database.service.ts';
import { Db } from './index.ts';
import { OwnershipService } from './ownership.service.ts';
import { RevisionRepository } from './revision.repository.ts';

@Module({
  providers: [
    OwnershipService,
    ChangeFeedService,
    {
      provide: DatabaseLeaseHolder,
      inject: [STUDY_OPTIONS, OwnershipService],
      useFactory: async (options: StudyOptions, ownership: OwnershipService) =>
        new DatabaseLeaseHolder(await ownership.acquire(options.databasePath))
    },
    {
      provide: Db,
      inject: [DatabaseLeaseHolder],
      useFactory: async (lease: DatabaseLeaseHolder) => {
        try {
          // An accepted restore replaces the file only while no connection is open.
          await activatePendingRestore(lease.path);

          return await Db.open(lease.path);
        } catch (error) {
          await lease.release();

          throw error;
        }
      }
    },
    DatabaseService,
    RevisionRepository
  ],
  exports: [Db, DatabaseService, ChangeFeedService, OwnershipService]
})
export class DatabaseModule {}
