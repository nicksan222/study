import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';

import { BackupSnapshotsStore } from './backup-snapshots.store.ts';
import { BackupsService } from './backups.service.ts';

/** Managed backups and restore acceptance; participants join with `@BackupParticipant()`. */
@Module({
  imports: [DiscoveryModule],
  providers: [BackupSnapshotsStore, BackupsService],
  exports: [BackupsService]
})
export class BackupsModule {}
