import { Global, Module } from '@nestjs/common';

import { DatabaseModule } from '../database.module.ts';
import { DATABASE_STRATEGIES } from '../database.service.ts';
import { OwnershipService } from '../ownership.service.ts';
import { RestoreActivation } from '../restore-activation.ts';
import { FileRestoreActivation } from './snapshots/file-restore-activation.ts';
import { SocketOwnershipService } from './socket-ownership.service.ts';
import { SqliteStrategy } from './strategies/sqlite/sqlite.strategy.ts';
import { TursoStrategy } from './strategies/turso/turso.strategy.ts';

/** The Bun implementations of the host ports `#core/database` declares. */
@Global()
@Module({
  // The Turso strategy publishes pulled changes on the library's change feed.
  imports: [DatabaseModule],
  providers: [
    { provide: OwnershipService, useClass: SocketOwnershipService },
    { provide: RestoreActivation, useClass: FileRestoreActivation },
    TursoStrategy,
    SqliteStrategy,
    // In order of preference; SQLite opens every library no other strategy claims.
    {
      provide: DATABASE_STRATEGIES,
      useFactory: (turso: TursoStrategy, sqlite: SqliteStrategy) => [turso, sqlite],
      inject: [TursoStrategy, SqliteStrategy]
    }
  ],
  exports: [OwnershipService, RestoreActivation, DATABASE_STRATEGIES]
})
export class BunDatabaseModule {}
