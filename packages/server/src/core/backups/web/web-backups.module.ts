import { Global, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';

import { BackupParticipants } from '../backup-participants.service.ts';
import { BackupsService } from '../backups.service.ts';
import { WebBackupsService } from './web-backups.service.ts';

/** The browser implementation of the host port `#core/backups` declares. */
@Global()
@Module({
  imports: [DiscoveryModule],
  providers: [{ provide: BackupsService, useClass: WebBackupsService }, BackupParticipants],
  exports: [BackupsService, BackupParticipants]
})
export class WebBackupsModule {}
