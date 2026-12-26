import { Global, Module } from '@nestjs/common';

import { OwnershipService } from '../ownership.service.ts';
import { SnapshotStore } from '../snapshots/snapshot-store.ts';
import { DatabaseStrategy } from '../strategies/database.strategy.ts';
import { WasmSqliteStrategy } from './wasm-sqlite.strategy.ts';
import { WasmSqlite } from './wasm-sqlite.ts';
import { WebLockOwnershipService } from './web-lock-ownership.service.ts';
import { WebSnapshotStore } from './web-snapshot-store.ts';

/** The browser implementations of the host ports `#core/database` declares. */
@Global()
@Module({
  providers: [
    { provide: OwnershipService, useClass: WebLockOwnershipService },
    WasmSqlite,
    { provide: SnapshotStore, useClass: WebSnapshotStore },
    { provide: DatabaseStrategy, useClass: WasmSqliteStrategy }
  ],
  exports: [OwnershipService, SnapshotStore, DatabaseStrategy]
})
export class WebDatabaseModule {}
