import { Module } from '@nestjs/common';

import { PdfTextConversionAgent } from './agents/pdf-text-conversion.agent.ts';
import { TextConversionAgent } from './agents/text-conversion.agent.ts';
import { VisionTranscriptionAgent } from './agents/vision-transcription.agent.ts';
import { SourcesController } from './sources.controller.ts';
import { SourcesRepository } from './sources.repository.ts';
import { SourcesService } from './sources.service.ts';
import { SourceCorrectionWorkflow } from './workflows/source-correction.workflow.ts';
import { SourceIngestionWorkflow } from './workflows/source-ingestion.workflow.ts';

@Module({
  controllers: [SourcesController],
  providers: [
    SourcesService,
    SourcesRepository,
    TextConversionAgent,
    VisionTranscriptionAgent,
    PdfTextConversionAgent,
    SourceIngestionWorkflow,
    SourceCorrectionWorkflow
  ],
  exports: [SourcesService]
})
export class SourcesModule {}
