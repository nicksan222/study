import { Module } from '@nestjs/common';

import { SettingsModule } from '../settings/settings.module.ts';
import { ParakeetStrategy } from './strategies/parakeet.strategy.ts';
import { SpeechRecognitionStrategy } from './strategies/speech-recognition.strategy.ts';
import { VoiceController } from './voice.controller.ts';
import { VoiceService } from './voice.service.ts';

@Module({
  imports: [SettingsModule],
  controllers: [VoiceController],
  providers: [VoiceService, { provide: SpeechRecognitionStrategy, useClass: ParakeetStrategy }]
})
export class VoiceModule {}
