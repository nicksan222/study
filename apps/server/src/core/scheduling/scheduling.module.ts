import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';

import { ReviewSchedulerService } from './review-scheduler.service.ts';

/**
 * Timed work through `@Cron`, `@Interval` and `@Timeout` on providers, and the review schedule
 * of rated cards through `ReviewSchedulerService`.
 */
@Module({
  imports: [ScheduleModule.forRoot()],
  providers: [ReviewSchedulerService],
  exports: [ScheduleModule, ReviewSchedulerService]
})
export class SchedulingModule {}
