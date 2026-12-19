import { Global, Module } from '@nestjs/common';

import { BackupsService } from '../backups.service.ts';
import { WebBackupsService } from './web-backups.service.ts';

/** The browser implementation of the host port `#core/backups` declares. */
@Global()
@Module({
  providers: [{ provide: BackupsService, useClass: WebBackupsService }],
  exports: [BackupsService]
})
export class WebBackupsModule {}
