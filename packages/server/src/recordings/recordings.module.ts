import { Module } from '@nestjs/common';

import { RecordingsController } from './recordings.controller.ts';
import { RecordingsRepository } from './recordings.repository.ts';
import { RecordingsService } from './recordings.service.ts';

@Module({
  controllers: [RecordingsController],
  providers: [RecordingsService, RecordingsRepository],
  exports: [RecordingsService]
})
export class RecordingsModule {}
