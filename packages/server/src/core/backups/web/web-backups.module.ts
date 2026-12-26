import { Global, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';

import { DatabaseModule } from '#core/database';

import { BackupArtifactsRepository } from '../backup-artifacts.repository.ts';
import { BackupParticipants } from '../backup-participants.service.ts';
import { BackupSnapshotsRepository } from '../backup-snapshots.repository.ts';
import { BackupsService } from '../backups.service.ts';

/** Backups kept in the browser's private storage beside the library. */
@Global()
@Module({
  imports: [DiscoveryModule, DatabaseModule],
  providers: [
    BackupsService,
    BackupArtifactsRepository,
    BackupSnapshotsRepository,
    BackupParticipants
  ],
  exports: [BackupsService, BackupParticipants]
})
export class WebBackupsModule {}
