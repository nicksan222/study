import { Module } from '@nestjs/common';

import { DatabaseModule } from '../database/database.module.ts';
import { ChangeStreamService } from './change-stream.service.ts';

@Module({
  imports: [DatabaseModule],
  providers: [ChangeStreamService],
  exports: [ChangeStreamService]
})
export class LiveModule {}
