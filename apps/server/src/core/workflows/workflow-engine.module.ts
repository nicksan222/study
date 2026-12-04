import { Module } from '@nestjs/common';
import { WorkflowsModule } from '@nestjs/workflows';

import { Clock } from '../clock/clock.service.ts';
import { AgentProgressService } from './agent-progress.service.ts';
import { SqliteWorkflowStore } from './sqlite-workflow.store.ts';
import { WorkflowControlService } from './workflow-control.service.ts';

/**
 * Durable workflows on the application database. `@Workflow()` classes are providers of their
 * feature module; their state, step results and timers live in SQLite and resume after a restart.
 */
@Module({
  imports: [
    WorkflowsModule.forRootAsync({
      inject: [Clock],
      useFactory: (clock: Clock) => ({ clock: { now: () => clock.now() } })
    })
  ],
  providers: [SqliteWorkflowStore, WorkflowControlService, AgentProgressService],
  exports: [WorkflowControlService, AgentProgressService]
})
export class WorkflowEngineModule {}
