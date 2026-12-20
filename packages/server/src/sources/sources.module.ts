import { Module } from '@nestjs/common';

import { PdfTextConversionAgent } from './agents/pdf-text-conversion.agent.ts';
import { TextConversionAgent } from './agents/text-conversion.agent.ts';
import { VisionTranscriptionAgent } from './agents/vision-transcription.agent.ts';
import { SourceBackupRepository } from './backups/source-backup.repository.ts';
import { SourcePublicationService } from './processing/source-publication.service.ts';
import { SourceCorrectionWorkflow } from './processing/workflows/source-correction.workflow.ts';
import { SourceIngestionWorkflow } from './processing/workflows/source-ingestion.workflow.ts';
import { SourceRetirementRepository } from './retirement/source-retirement.repository.ts';
import { SourceRetirementService } from './retirement/source-retirement.service.ts';
import { SourceConversionService } from './source-conversion.service.ts';
import { SourceReadingService } from './source-reading.service.ts';
import { SourcesController } from './sources.controller.ts';
import { SourcesRepository } from './sources.repository.ts';
import { SourcesService } from './sources.service.ts';

@Module({
  controllers: [SourcesController],
  providers: [
    SourcesService,
    SourceConversionService,
    SourceReadingService,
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
  exports: [SourcesService, SourceConversionService, SourceReadingService]
})
export class SourcesModule {}
