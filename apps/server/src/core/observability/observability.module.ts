import { Module } from '@nestjs/common';

import { UsageRepository } from './usage.repository.ts';
import { UsageService } from './usage.service.ts';

/** Model usage accounting and privacy-safe diagnostic metadata. */
@Module({
  providers: [UsageRepository, UsageService],
  exports: [UsageService]
})
export class ObservabilityModule {}
