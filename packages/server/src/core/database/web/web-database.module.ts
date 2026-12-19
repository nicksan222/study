import { Global, Module } from '@nestjs/common';

import { DATABASE_STRATEGIES } from '../database.service.ts';
import { OwnershipService } from '../ownership.service.ts';
import { RestoreActivation } from '../restore-activation.ts';
import { WasmSqliteStrategy } from './wasm-sqlite.strategy.ts';
import { WebLockOwnershipService } from './web-lock-ownership.service.ts';
import { WebRestoreActivation } from './web-restore-activation.ts';

/** The browser implementations of the host ports `#core/database` declares. */
@Global()
@Module({
  providers: [
    { provide: OwnershipService, useClass: WebLockOwnershipService },
    { provide: RestoreActivation, useClass: WebRestoreActivation },
    WasmSqliteStrategy,
    {
      provide: DATABASE_STRATEGIES,
      useFactory: (wasm: WasmSqliteStrategy) => [wasm],
      inject: [WasmSqliteStrategy]
    }
  ],
  exports: [OwnershipService, RestoreActivation, DATABASE_STRATEGIES]
})
export class WebDatabaseModule {}
