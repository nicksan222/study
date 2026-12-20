import { Global, Module } from '@nestjs/common';

import { OwnershipService } from '../ownership.service.ts';
import { RestoreActivation } from '../restore-activation.ts';
import { DatabaseStrategy } from '../strategies/database.strategy.ts';
import { FileRestoreActivation } from './snapshots/file-restore-activation.ts';
import { SocketOwnershipService } from './socket-ownership.service.ts';
import { SqliteStrategy } from './strategies/sqlite/sqlite.strategy.ts';

/** The Bun implementations of the host ports `#core/database` declares. */
@Global()
@Module({
  providers: [
    { provide: OwnershipService, useClass: SocketOwnershipService },
    { provide: RestoreActivation, useClass: FileRestoreActivation },
    { provide: DatabaseStrategy, useClass: SqliteStrategy }
  ],
  exports: [OwnershipService, RestoreActivation, DatabaseStrategy]
})
export class BunDatabaseModule {}
