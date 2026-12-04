import { Module } from '@nestjs/common';
import { RecordingsController } from './recordings.controller.ts';
import { RecordingsService } from './recordings.service.ts';
import { RecordingsRepository } from './recordings.repository.ts';

@Module({
  controllers: [RecordingsController],
  providers: [RecordingsService, RecordingsRepository]
})
export class RecordingsModule {}
