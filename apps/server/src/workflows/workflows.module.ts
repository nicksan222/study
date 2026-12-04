import { Module } from '@nestjs/common';
import { WorkflowsController } from './workflows.controller.ts';
import { WorkflowsService } from './workflows.service.ts';
import { WorkflowsRepository } from './workflows.repository.ts';

@Module({
  controllers: [WorkflowsController],
  providers: [WorkflowsService, WorkflowsRepository]
})
export class WorkflowsModule {}
