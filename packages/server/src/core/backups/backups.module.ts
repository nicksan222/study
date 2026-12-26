import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';

import { DatabaseModule } from '#core/database';

import { BackupArtifactsRepository } from './backup-artifacts.repository.ts';
import { BackupParticipants } from './backup-participants.service.ts';
import { BackupSnapshotsRepository } from './backup-snapshots.repository.ts';

/**
 * What backups share on every host; participants join with `@BackupParticipant()`. The host
 * module provides `BackupsService`.
 */
@Module({
  imports: [DiscoveryModule, DatabaseModule],
  providers: [BackupArtifactsRepository, BackupSnapshotsRepository, BackupParticipants],
  exports: [
    DatabaseModule,
    BackupArtifactsRepository,
    BackupSnapshotsRepository,
    BackupParticipants
  ]
})
export class BackupsModule {}
