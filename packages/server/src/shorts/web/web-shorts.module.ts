import { Global, Module } from '@nestjs/common';

import { ShortRenderer } from '../rendering/support/short-renderer.ts';
import { WebShortRenderer } from './web-short-renderer.service.ts';

/** The browser implementation of the host port `#shorts` declares. */
@Global()
@Module({
  providers: [{ provide: ShortRenderer, useClass: WebShortRenderer }],
  exports: [ShortRenderer]
})
export class WebShortsModule {}
