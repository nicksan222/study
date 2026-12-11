import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';

import { NotesModule } from '../notes/notes.module.ts';
import { NOTE_MATERIAL_LINKS } from '../notes/notes.service.ts';
import { PagesModule } from '../pages/pages.module.ts';
import { SourcesModule } from '../sources/sources.module.ts';
import { FlashcardsTitledAgent } from './agents/flashcards-titled.agent.ts';
import { FlashcardsAgent } from './agents/flashcards.agent.ts';
import { GenerationPlanAgent } from './agents/generation-plan.agent.ts';
import { NoveltyReviewAgent } from './agents/novelty-review.agent.ts';
import { QuizTitledAgent } from './agents/quiz-titled.agent.ts';
import { QuizAgent } from './agents/quiz.agent.ts';
import { StudyNotesAgent } from './agents/study-notes.agent.ts';
import { WrittenExamAgent } from './agents/written-exam.agent.ts';
import { MaterialGenerationHistoryRepository } from './generation/material-generation-history.repository.ts';
import { MaterialGenerationPublicationRepository } from './generation/material-generation-publication.repository.ts';
import { MaterialGenerationRequestsRepository } from './generation/material-generation-requests.repository.ts';
import { MaterialGenerationRepository } from './generation/material-generation.repository.ts';
import { MaterialCitationsRepository } from './library/material-citations.repository.ts';
import { MaterialContentRepository } from './library/material-content.repository.ts';
import { MaterialExactInputsRepository } from './library/material-exact-inputs.repository.ts';
import { MaterialListRepository } from './library/material-list.repository.ts';
import { MaterialReadsRepository } from './library/material-reads.repository.ts';
import { MaterialVersionsRepository } from './library/material-versions.repository.ts';
import { MaterialWritesRepository } from './library/material-writes.repository.ts';
import { MaterialRetirementService } from './material-retirement.service.ts';
import { MaterialsController } from './materials.controller.ts';
import { MaterialsRepository } from './materials.repository.ts';
import { MaterialsService } from './materials.service.ts';
import { MaterialBackupRepository } from './portability/material-backup.repository.ts';
import { MaterialExportRepository } from './portability/material-export.repository.ts';
import { MaterialDeletionOwnershipRepository } from './retirement/material-deletion-ownership.repository.ts';
import { MaterialDeletionRepository } from './retirement/material-deletion.repository.ts';
import { MaterialGenerationCleanupRepository } from './retirement/material-generation-cleanup.repository.ts';
import { MaterialHistoryRepository } from './retirement/material-history.repository.ts';
import { MaterialDeletionWorkflow } from './workflows/material-deletion.workflow.ts';
import { MaterialGenerationWorkflow } from './workflows/material-generation.workflow.ts';
import { MaterialHistoryWorkflow } from './workflows/material-history.workflow.ts';

@Module({
  imports: [DiscoveryModule, SourcesModule, PagesModule, NotesModule],
  controllers: [MaterialsController],
  providers: [
    MaterialBackupRepository,
    MaterialDeletionOwnershipRepository,
    MaterialDeletionRepository,
    MaterialExportRepository,
    MaterialHistoryRepository,
    MaterialsService,
    MaterialGenerationRepository,
    MaterialGenerationRequestsRepository,
    MaterialGenerationPublicationRepository,
    MaterialGenerationHistoryRepository,
    MaterialRetirementService,
    MaterialsRepository,
    MaterialReadsRepository,
    MaterialWritesRepository,
    MaterialContentRepository,
    MaterialCitationsRepository,
    MaterialExactInputsRepository,
    MaterialVersionsRepository,
    MaterialListRepository,
    MaterialGenerationCleanupRepository,
    WrittenExamAgent,
    GenerationPlanAgent,
    NoveltyReviewAgent,
    StudyNotesAgent,
    QuizAgent,
    QuizTitledAgent,
    FlashcardsAgent,
    FlashcardsTitledAgent,
    MaterialGenerationWorkflow,
    MaterialDeletionWorkflow,
    MaterialHistoryWorkflow,
    { provide: NOTE_MATERIAL_LINKS, useExisting: MaterialsService }
  ],
  exports: [MaterialsService]
})
export class MaterialsModule {}

export { MaterialRetirementParticipant } from './material-retirement.service.ts';
