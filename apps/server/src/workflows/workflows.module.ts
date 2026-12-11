import { Module } from '@nestjs/common';

import { WorkflowsController } from './workflows.controller.ts';
import { WorkflowsRepository } from './workflows.repository.ts';
import { WorkflowsService } from './workflows.service.ts';

@Module({
  controllers: [WorkflowsController],
  providers: [WorkflowsService, WorkflowsRepository],
  exports: [WorkflowsService]
})
export class WorkflowsModule {}
