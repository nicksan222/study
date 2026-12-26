import { Global, Module } from '@nestjs/common';

import { BackupsModule } from '../backups.module.ts';
import { BackupsService } from '../backups.service.ts';
import { FileBackupsService } from './file-backups.service.ts';

/** Backups on a host that can also restore another file on disk. */
@Global()
@Module({
  imports: [BackupsModule],
  providers: [FileBackupsService, { provide: BackupsService, useExisting: FileBackupsService }],
  exports: [BackupsModule, BackupsService, FileBackupsService]
})
export class BunBackupsModule {}
