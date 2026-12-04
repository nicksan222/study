import { Module } from '@nestjs/common';

import { LearningController } from './learning.controller.ts';
import { LearningRepository } from './learning.repository.ts';
import { LearningService } from './learning.service.ts';

@Module({
  controllers: [LearningController],
  providers: [LearningService, LearningRepository]
})
export class LearningModule {}
