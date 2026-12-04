import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';

/**
 * Timed work through `@Cron`, `@Interval` and `@Timeout` on providers. Review scheduling is the
 * pure `fsrs.ts`, imported directly by the features that rate cards.
 */
@Module({
  imports: [ScheduleModule.forRoot()],
  exports: [ScheduleModule]
})
export class SchedulingModule {}
