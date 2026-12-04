import { Module } from '@nestjs/common';

import { SettingsModule } from '../settings/settings.module.ts';
import { parakeetStrategy } from './strategies/parakeet.strategy.ts';
import { VoiceController } from './voice.controller.ts';
import { SPEECH_RECOGNITION, VoiceService } from './voice.service.ts';

@Module({
  imports: [SettingsModule],
  controllers: [VoiceController],
  providers: [VoiceService, { provide: SPEECH_RECOGNITION, useValue: parakeetStrategy }],
  exports: [VoiceService]
})
export class VoiceModule {}
