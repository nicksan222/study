import { Global, Module } from '@nestjs/common';

import { OwnershipService } from '../ownership.service.ts';
import { SnapshotStore } from '../snapshots/snapshot-store.ts';
import { DatabaseStrategy } from '../strategies/database.strategy.ts';
import { BunSnapshotStore } from './snapshots/bun-snapshot-store.ts';
import { SocketOwnershipService } from './socket-ownership.service.ts';
import { SqliteStrategy } from './sqlite.strategy.ts';

/** The Bun implementations of the host ports `#core/database` declares. */
@Global()
@Module({
  providers: [
    { provide: OwnershipService, useClass: SocketOwnershipService },
    { provide: SnapshotStore, useClass: BunSnapshotStore },
    { provide: DatabaseStrategy, useClass: SqliteStrategy }
  ],
  exports: [OwnershipService, SnapshotStore, DatabaseStrategy]
})
export class BunDatabaseModule {}
