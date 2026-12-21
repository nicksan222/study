import { Global, Module } from '@nestjs/common';

import { LibraryImage } from '../library-image.repository.ts';
import { BunLibraryImage } from './bun-library-image.repository.ts';

/** The Bun implementation of the host port the sync feature declares. */
@Global()
@Module({
  providers: [{ provide: LibraryImage, useClass: BunLibraryImage }],
  exports: [LibraryImage]
})
export class BunSyncModule {}
