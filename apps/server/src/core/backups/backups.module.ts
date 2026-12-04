import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';

import { BackupsService } from './backups.service.ts';

/** Managed backups and restore acceptance; participants join with `@BackupParticipant()`. */
@Module({
  imports: [DiscoveryModule],
  providers: [BackupsService],
  exports: [BackupsService]
})
export class BackupsModule {}
