import { Global, Module } from '@nestjs/common';

import { OwnershipService } from '../ownership.service.ts';
import { DatabaseStrategy } from '../strategies/database.strategy.ts';
import { WasmSqliteStrategy } from './wasm-sqlite.strategy.ts';
import { WasmSqlite } from './wasm-sqlite.ts';
import { WebLockOwnershipService } from './web-lock-ownership.service.ts';
import { WebSnapshotStrategy } from './web-snapshot.strategy.ts';

/** The browser implementations of the host ports `#core/database` declares. */
@Global()
@Module({
  providers: [
    { provide: OwnershipService, useClass: WebLockOwnershipService },
    WasmSqlite,
    WebSnapshotStrategy,
    { provide: DatabaseStrategy, useClass: WasmSqliteStrategy }
  ],
  exports: [OwnershipService, DatabaseStrategy]
})
export class WebDatabaseModule {}
