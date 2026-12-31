import { Module } from '@nestjs/common';

import { WebAiModule } from '#core/ai/web';
import { WebBackupsModule } from '#core/backups/web';
import { WebDatabaseModule } from '#core/database/web';
import { WebSpeechModule } from '#core/speech/web';
import { WebShortsModule } from '#shorts/web';
import { WebSyncModule } from '#sync/web';

/** The host module for a browser worker: every host port, implemented on Web APIs. */
@Module({
  imports: [
    WebDatabaseModule,
    WebBackupsModule,
    WebSpeechModule,
    WebAiModule,
    WebShortsModule,
    WebSyncModule
  ]
})
export class WebModule {}
