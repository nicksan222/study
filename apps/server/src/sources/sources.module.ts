import { Module } from '@nestjs/common';
import { SourcesController } from './sources.controller.ts';
import { SourcesService } from './sources.service.ts';
import { SourcesRepository } from './sources.repository.ts';

@Module({
  controllers: [SourcesController],
  providers: [SourcesService, SourcesRepository]
})
export class SourcesModule {}
