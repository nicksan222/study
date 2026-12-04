import { Module } from '@nestjs/common';
import { ObservabilityModule } from './observability.module.js';

@Module({
  imports: [ObservabilityModule]
})
export class AiModule {}
