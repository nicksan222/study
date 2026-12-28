import { Global, Module } from '@nestjs/common';

import { ShortRenderer } from '../rendering/support/short-renderer.ts';
import { BunShortRenderer } from './bun-short-renderer.service.ts';

/** The Bun implementation of the host port `#shorts` declares. */
@Global()
@Module({
  providers: [{ provide: ShortRenderer, useClass: BunShortRenderer }],
  exports: [ShortRenderer]
})
export class BunShortsModule {}
