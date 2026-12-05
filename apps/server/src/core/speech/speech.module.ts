import { Module } from '@nestjs/common';

import { SpeechService } from './speech.service.ts';
import { VoiceModelsService } from './voice-models.service.ts';

/** Local speech recognition and the explicit installation of its model files. */
@Module({
  providers: [SpeechService, VoiceModelsService],
  exports: [SpeechService, VoiceModelsService]
})
export class SpeechModule {}
