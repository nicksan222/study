import { Module } from '@nestjs/common';

import { BackupSnapshotsRepository } from '../backups/backup-snapshots.repository.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import { DATABASE_STRATEGIES, DatabaseService } from './database.service.ts';
import { OwnershipService } from './ownership.service.ts';
import { RevisionRepository } from './revision.repository.ts';
import { SqliteStrategy } from './strategies/sqlite/sqlite.strategy.ts';
import { TursoStrategy } from './strategies/turso/turso.strategy.ts';

@Module({
  providers: [
    OwnershipService,
    ChangeFeedService,
    DatabaseService,
    RevisionRepository,
    BackupSnapshotsRepository,
    TursoStrategy,
    SqliteStrategy,
    // In order of preference; SQLite opens every library no other strategy claims.
    {
      provide: DATABASE_STRATEGIES,
      useFactory: (turso: TursoStrategy, sqlite: SqliteStrategy) => [turso, sqlite],
      inject: [TursoStrategy, SqliteStrategy]
    }
  ],
  exports: [DatabaseService, ChangeFeedService, BackupSnapshotsRepository]
})
export class DatabaseModule {}
