import { Module } from '@nestjs/common';
import { BackupsModule } from './backups.module.js';
import { SpeechModule } from './speech.module.js';
import { SchedulingModule } from './scheduling.module.js';

@Module({
  imports: [BackupsModule, SpeechModule, SchedulingModule]
})
export class ObservabilityModule {}
