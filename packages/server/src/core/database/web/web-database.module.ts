import { Global, Module } from '@nestjs/common';

import { OwnershipService } from '../ownership.service.ts';
import { RestoreActivation } from '../restore-activation.ts';
import { DatabaseStrategy } from '../strategies/database.strategy.ts';
import { WasmSqliteStrategy } from './wasm-sqlite.strategy.ts';
import { WebLockOwnershipService } from './web-lock-ownership.service.ts';
import { WebRestoreActivation } from './web-restore-activation.ts';

/** The browser implementations of the host ports `#core/database` declares. */
@Global()
@Module({
  providers: [
    { provide: OwnershipService, useClass: WebLockOwnershipService },
    { provide: RestoreActivation, useClass: WebRestoreActivation },
    { provide: DatabaseStrategy, useClass: WasmSqliteStrategy }
  ],
  exports: [OwnershipService, RestoreActivation, DatabaseStrategy]
})
export class WebDatabaseModule {}
