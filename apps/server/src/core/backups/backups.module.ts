import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';

import { DatabaseModule } from '../database/database.module.ts';
import { BackupsService } from './backups.service.ts';

/** Managed backups and restore acceptance; participants join with `@BackupParticipant()`. */
@Module({
  imports: [DiscoveryModule, DatabaseModule],
  providers: [BackupsService],
  exports: [BackupsService]
})
export class BackupsModule {}
