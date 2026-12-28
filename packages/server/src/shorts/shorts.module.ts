import { Module } from '@nestjs/common';

import { MaterialsModule } from '#materials';
import { SourcesModule } from '#sources';

import { ShortPublicationService } from './short-publication.service.ts';
import { ShortVideoService } from './short-video.service.ts';
import { ShortsController } from './shorts.controller.ts';
import { ShortsRepository } from './shorts.repository.ts';
import { ShortsService } from './shorts.service.ts';
import { ShortRenderingWorkflow } from './workflows/short-rendering.workflow.ts';

@Module({
  imports: [MaterialsModule, SourcesModule],
  controllers: [ShortsController],
  providers: [
    ShortsRepository,
    ShortPublicationService,
    ShortVideoService,
    ShortsService,
    ShortRenderingWorkflow
  ],
  exports: [ShortsService]
})
export class ShortsModule {}
