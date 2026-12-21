import { Global, Module } from '@nestjs/common';

import { LibraryImage } from '../library-image.repository.ts';
import { WebLibraryImage } from './web-library-image.repository.ts';

/** The browser implementation of the host port the sync feature declares. */
@Global()
@Module({
  providers: [{ provide: LibraryImage, useClass: WebLibraryImage }],
  exports: [LibraryImage]
})
export class WebSyncModule {}
