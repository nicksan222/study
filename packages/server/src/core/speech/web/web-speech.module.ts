import { Global, Module } from '@nestjs/common';

import { SpeechService } from '../speech.service.ts';
import { VoiceModelsService } from '../voice-models.service.ts';
import { WebSpeechService } from './web-speech.service.ts';
import { WebVoiceModelsService } from './web-voice-models.service.ts';

/** The browser implementations of the host ports `#core/speech` declares. */
@Global()
@Module({
  providers: [
    { provide: SpeechService, useClass: WebSpeechService },
    { provide: VoiceModelsService, useClass: WebVoiceModelsService }
  ],
  exports: [SpeechService, VoiceModelsService]
})
export class WebSpeechModule {}
