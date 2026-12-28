import { Module } from '@nestjs/common';

import { SettingsModule } from '#settings';

import { NarrationService } from './narration.service.ts';
import { ParakeetStrategy } from './strategies/parakeet.strategy.ts';
import { SpeechRecognitionStrategy } from './strategies/speech-recognition.strategy.ts';
import { SupertonicStrategy } from './strategies/supertonic.strategy.ts';
import { VoiceController } from './voice.controller.ts';
import { VoiceService } from './voice.service.ts';

@Module({
  imports: [SettingsModule],
  controllers: [VoiceController],
  providers: [
    VoiceService,
    NarrationService,
    SupertonicStrategy,
    { provide: SpeechRecognitionStrategy, useClass: ParakeetStrategy }
  ],
  exports: [NarrationService]
})
export class VoiceModule {}
