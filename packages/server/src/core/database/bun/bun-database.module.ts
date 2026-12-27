import { Global, Module } from '@nestjs/common';

import { OwnershipService } from '../ownership.service.ts';
import { DatabaseStrategy } from '../strategies/database.strategy.ts';
import { BunSnapshotStrategy } from './snapshots/bun-snapshot.strategy.ts';
import { SocketOwnershipService } from './socket-ownership.service.ts';
import { SqliteStrategy } from './sqlite.strategy.ts';

/** The Bun implementations of the host ports `#core/database` declares. */
@Global()
@Module({
  providers: [
    { provide: OwnershipService, useClass: SocketOwnershipService },
    BunSnapshotStrategy,
    { provide: DatabaseStrategy, useClass: SqliteStrategy }
  ],
  exports: [OwnershipService, DatabaseStrategy]
})
export class BunDatabaseModule {}
