import { Module } from '@nestjs/common';

import { MaterialsModule } from '#materials';
import { SourcesModule } from '#sources';
import { VoiceModule } from '#voice';

import { ShortNotesAgent } from './agents/short-notes.agent.ts';
import { ShortScriptAgent } from './agents/short-script.agent.ts';
import { ShortsPlanAgent } from './agents/shorts-plan.agent.ts';
import { ShortPublicationService } from './short-publication.service.ts';
import { ShortVideoService } from './short-video.service.ts';
import { ShortWorkService } from './short-work.service.ts';
import { ShortWritingService } from './short-writing.service.ts';
import { ShortsController } from './shorts.controller.ts';
import { ShortsRepository } from './shorts.repository.ts';
import { ShortsService } from './shorts.service.ts';
import { ShortRenderingWorkflow } from './workflows/short-rendering.workflow.ts';
import { ShortsGenerationWorkflow } from './workflows/shorts-generation.workflow.ts';

@Module({
  imports: [MaterialsModule, SourcesModule, VoiceModule],
  controllers: [ShortsController],
  providers: [
    ShortsRepository,
    ShortPublicationService,
    ShortVideoService,
    ShortWorkService,
    ShortWritingService,
    ShortsService,
    ShortsPlanAgent,
    ShortScriptAgent,
    ShortNotesAgent,
    ShortsGenerationWorkflow,
    ShortRenderingWorkflow
  ],
  exports: [ShortsService]
})
export class ShortsModule {}
