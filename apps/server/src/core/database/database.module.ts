import { Module } from '@nestjs/common';
import { Db } from '@study/db';

import { STUDY_OPTIONS } from '../config/study-options.ts';
import type { StudyOptions } from '../config/study-options.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import { DatabaseLeaseHolder } from './database-lease.ts';
import { DatabaseService } from './database.service.ts';
import { OwnershipService } from './ownership.service.ts';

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
          return await Db.open(lease.path);
        } catch (error) {
          await lease.release();

          throw error;
        }
      }
    },
    DatabaseService
  ],
  exports: [DatabaseService, ChangeFeedService, OwnershipService]
})
export class DatabaseModule {}
