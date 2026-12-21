import { Module } from '@nestjs/common';

import { SyncService } from './sync.service.ts';

/** Library sync. The host supplies `LibraryImage` and the provider supplies `RemoteStore`. */
@Module({
  providers: [SyncService],
  exports: [SyncService]
})
export class SyncModule {}
