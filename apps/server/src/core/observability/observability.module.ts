import { Module } from '@nestjs/common';

import { UsageRepository } from './usage.repository.ts';
import { UsageService } from './usage.service.ts';
import { WorkflowMetrics } from './workflow-metrics.service.ts';

/** Local model usage history and application metrics. */
@Module({
  providers: [UsageRepository, UsageService, WorkflowMetrics],
  exports: [UsageService]
})
export class ObservabilityModule {}
