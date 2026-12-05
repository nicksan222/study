import { Module } from '@nestjs/common';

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
import { MaterialRetirementService } from './material-retirement.service.ts';
import { MaterialsController } from './materials.controller.ts';
import { MaterialsRepository } from './materials.repository.ts';
import { MaterialsService } from './materials.service.ts';
import { MaterialDeletionWorkflow } from './workflows/material-deletion.workflow.ts';
import { MaterialGenerationWorkflow } from './workflows/material-generation.workflow.ts';
import { MaterialHistoryWorkflow } from './workflows/material-history.workflow.ts';

@Module({
  imports: [SourcesModule, PagesModule, NotesModule],
  controllers: [MaterialsController],
  providers: [
    MaterialsService,
    MaterialRetirementService,
    MaterialsRepository,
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
  exports: [MaterialsService, MaterialRetirementService]
})
export class MaterialsModule {}

export { MaterialRetirementService } from './material-retirement.service.ts';
export type { MaterialLearningParticipant } from './material-retirement.service.ts';
