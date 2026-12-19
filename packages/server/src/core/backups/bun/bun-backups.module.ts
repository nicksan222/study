import { Global, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';

import { DatabaseModule } from '#core/database';

import { BackupsService } from '../backups.service.ts';
import { BackupSnapshotsRepository } from './backup-snapshots.repository.ts';
import { FileBackupsService } from './file-backups.service.ts';

/** Backups kept as files beside the library; participants join with `@BackupParticipant()`. */
@Global()
@Module({
  imports: [DiscoveryModule, DatabaseModule],
  providers: [
    FileBackupsService,
    { provide: BackupsService, useExisting: FileBackupsService },
    BackupSnapshotsRepository
  ],
  exports: [BackupsService]
})
export class BunBackupsModule {}
