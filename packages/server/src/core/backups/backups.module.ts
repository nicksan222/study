import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';

import { DatabaseModule } from '#core/database';

import { BackupSnapshotsRepository } from './backup-snapshots.repository.ts';
import { BackupsService } from './backups.service.ts';

/** Managed backups and restore acceptance; participants join with `@BackupParticipant()`. */
@Module({
  imports: [DiscoveryModule, DatabaseModule],
  providers: [BackupsService, BackupSnapshotsRepository],
  exports: [BackupsService]
})
export class BackupsModule {}
