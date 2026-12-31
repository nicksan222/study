import { Module } from '@nestjs/common';

import { BunAiModule } from '#core/ai/bun';
import { BunBackupsModule } from '#core/backups/bun';
import { BunConfigModule } from '#core/config/bun';
import { BunDatabaseModule } from '#core/database/bun';
import { BunSpeechModule } from '#core/speech/bun';
import { BunShortsModule } from '#shorts/bun';
import { BunSyncModule } from '#sync/bun';

/** The host module for the Bun process: every host port, implemented on Bun. */
@Module({
  imports: [
    BunConfigModule,
    BunDatabaseModule,
    BunBackupsModule,
    BunSpeechModule,
    BunAiModule,
    BunShortsModule,
    BunSyncModule
  ]
})
export class BunModule {}
