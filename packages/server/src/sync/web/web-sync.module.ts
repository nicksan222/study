import { Global, Module } from '@nestjs/common';

import { LibraryImage } from '../library-image.repository.ts';
import { SyncStateStore } from '../sync-state.repository.ts';
import { WebLibraryImage } from './web-library-image.repository.ts';
import { WebSyncStateStore } from './web-sync-state.repository.ts';

/** The browser implementations of the host ports the sync feature declares. */
@Global()
@Module({
  providers: [
    { provide: LibraryImage, useClass: WebLibraryImage },
    { provide: SyncStateStore, useClass: WebSyncStateStore }
  ],
  exports: [LibraryImage, SyncStateStore]
})
export class WebSyncModule {}
