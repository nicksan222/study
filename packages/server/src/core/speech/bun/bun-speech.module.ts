import { Global, Module } from '@nestjs/common';

import { SpeechService } from '../speech.service.ts';
import { VoiceModelsService } from '../voice-models.service.ts';
import { BunSpeechService } from './bun-speech.service.ts';
import { BunVoiceModelsService } from './bun-voice-models.service.ts';

/** The Bun implementations of the host ports `#core/speech` declares. */
@Global()
@Module({
  providers: [
    { provide: SpeechService, useClass: BunSpeechService },
    { provide: VoiceModelsService, useClass: BunVoiceModelsService }
  ],
  exports: [SpeechService, VoiceModelsService]
})
export class BunSpeechModule {}
