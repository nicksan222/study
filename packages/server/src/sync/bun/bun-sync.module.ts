import { Global, Module } from '@nestjs/common';

import { LibraryImage } from '../library-image.repository.ts';
import { SyncStateStore } from '../sync-state.repository.ts';
import { BunLibraryImage } from './bun-library-image.repository.ts';
import { BunSyncStateStore } from './bun-sync-state.repository.ts';

/** The Bun implementations of the host ports the sync feature declares. */
@Global()
@Module({
  providers: [
    { provide: LibraryImage, useClass: BunLibraryImage },
    { provide: SyncStateStore, useClass: BunSyncStateStore }
  ],
  exports: [LibraryImage, SyncStateStore]
})
export class BunSyncModule {}
