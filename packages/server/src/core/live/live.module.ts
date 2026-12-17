import { Module } from '@nestjs/common';

import { DatabaseModule } from '#core/database';

import { ChangeStreamService } from './change-stream.service.ts';

@Module({
  imports: [DatabaseModule],
  providers: [ChangeStreamService],
  exports: [ChangeStreamService]
})
export class LiveModule {}
