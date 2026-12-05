import { Module } from '@nestjs/common';

import { AiCoreModule } from '../core/ai/ai.module.ts';
import { MaterialsModule } from '../materials/materials.module.ts';
import { SettingsModule } from '../settings/settings.module.ts';
import { LearningController } from './learning.controller.ts';
import { LearningService } from './learning.service.ts';
import { PracticeRepository } from './practice/practice.repository.ts';
import { PracticeFailureWorkflow } from './practice/workflows/practice-failure.workflow.ts';
import { PracticePublicationWorkflow } from './practice/workflows/practice-publication.workflow.ts';
import { PracticeSlotWorkflow } from './practice/workflows/practice-slot.workflow.ts';
import { LearningGradeAgent } from './quizzes/agents/learning-grade.agent.ts';
import { LearningRepository } from './quizzes/learning.repository.ts';
import { GradingWorkflow } from './quizzes/workflows/grading.workflow.ts';
import { LearningRetirementService } from './retirement/learning-retirement.service.ts';
import { LearningReviewRepository } from './review/learning-review.repository.ts';

@Module({
  imports: [MaterialsModule, SettingsModule, AiCoreModule],
  controllers: [LearningController],
  providers: [
    LearningService,
    LearningRepository,
    LearningReviewRepository,
    LearningRetirementService,
    PracticeRepository,
    LearningGradeAgent,
    GradingWorkflow,
    PracticeSlotWorkflow,
    PracticePublicationWorkflow,
    PracticeFailureWorkflow
  ],
  exports: [LearningService]
})
export class LearningModule {}
