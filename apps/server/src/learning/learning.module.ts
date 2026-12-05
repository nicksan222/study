import { Module } from '@nestjs/common';

import { AiCoreModule } from '../core/ai/ai.module.ts';
import { MaterialsModule } from '../materials/materials.module.ts';
import { SettingsModule } from '../settings/settings.module.ts';
import { LearningGradeAgent } from './agents/learning-grade.agent.ts';
import { LearningReviewRepository } from './learning-review.repository.ts';
import { LearningController } from './learning.controller.ts';
import { LearningRepository } from './learning.repository.ts';
import { LearningService } from './learning.service.ts';
import { PracticeRepository } from './practice.repository.ts';
import { GradingWorkflow } from './workflows/grading.workflow.ts';
import { PracticeFailureWorkflow } from './workflows/practice-failure.workflow.ts';
import { PracticePublicationWorkflow } from './workflows/practice-publication.workflow.ts';
import { PracticeSlotWorkflow } from './workflows/practice-slot.workflow.ts';

@Module({
  imports: [MaterialsModule, SettingsModule, AiCoreModule],
  controllers: [LearningController],
  providers: [
    LearningService,
    LearningRepository,
    LearningReviewRepository,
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
