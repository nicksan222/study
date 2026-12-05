import { Module } from '@nestjs/common';

import { PdfTextConversionAgent } from './agents/pdf-text-conversion.agent.ts';
import { TextConversionAgent } from './agents/text-conversion.agent.ts';
import { VisionTranscriptionAgent } from './agents/vision-transcription.agent.ts';
import { SourceBackupRepository } from './source-backup.repository.ts';
import { SourceConversionService } from './source-conversion.service.ts';
import { SourcePublicationService } from './source-publication.service.ts';
import { SourceRetirementRepository } from './source-retirement.repository.ts';
import { SourceRetirementService } from './source-retirement.service.ts';
import { SourcesController } from './sources.controller.ts';
import { SourcesRepository } from './sources.repository.ts';
import { SourcesService } from './sources.service.ts';
import { SourceCorrectionWorkflow } from './workflows/source-correction.workflow.ts';
import { SourceIngestionWorkflow } from './workflows/source-ingestion.workflow.ts';

@Module({
  controllers: [SourcesController],
  providers: [
    SourcesService,
    SourceConversionService,
    SourcePublicationService,
    SourcesRepository,
    SourceBackupRepository,
    SourceRetirementRepository,
    SourceRetirementService,
    TextConversionAgent,
    VisionTranscriptionAgent,
    PdfTextConversionAgent,
    SourceIngestionWorkflow,
    SourceCorrectionWorkflow
  ],
  exports: [SourcesService, SourceConversionService]
})
export class SourcesModule {}
