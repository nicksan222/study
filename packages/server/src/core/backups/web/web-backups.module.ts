import { Global, Module } from '@nestjs/common';

import { BackupsModule } from '../backups.module.ts';
import { BackupsService } from '../backups.service.ts';

/** Backups kept in the browser's private storage beside the library. */
@Global()
@Module({
  imports: [BackupsModule],
  providers: [BackupsService],
  exports: [BackupsModule, BackupsService]
})
export class WebBackupsModule {}
