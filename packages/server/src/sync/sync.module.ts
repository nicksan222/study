import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';

import { ChatGptModule } from '#core/ai';

import { DropboxSyncProvider } from './strategies/dropbox.strategy.ts';
import { GoogleDriveSyncProvider } from './strategies/googledrive.strategy.ts';
import { OneDriveSyncProvider } from './strategies/onedrive.strategy.ts';
import { SyncEngine } from './sync-engine.service.ts';
import { SyncController } from './sync.controller.ts';
import { SyncService } from './sync.service.ts';

/**
 * Library sync with cloud storage. The host supplies `LibraryImage` and `SyncStateStore`; each
 * provider listed here is discovered by its `@SyncProviderStrategy()` and needs nothing else.
 */
@Module({
  imports: [DiscoveryModule, ChatGptModule],
  controllers: [SyncController],
  providers: [
    SyncEngine,
    SyncService,
    DropboxSyncProvider,
    GoogleDriveSyncProvider,
    OneDriveSyncProvider
  ],
  exports: [SyncService]
})
export class SyncModule {}
