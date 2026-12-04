import { Module } from '@nestjs/common';

import { VoiceController } from './voice.controller.ts';
import { VoiceService } from './voice.service.ts';

@Module({
  controllers: [VoiceController],
  providers: [VoiceService]
})
export class VoiceModule {}
