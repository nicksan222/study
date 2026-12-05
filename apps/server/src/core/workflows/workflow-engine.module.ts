import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { WorkflowsModule } from '@nestjs/workflows';

import { Clock } from '../clock/clock.service.ts';
import { AgentProgressRepository } from './agent-progress.repository.ts';
import { AgentProgressService } from './agent-progress.service.ts';
import { SqliteWorkflowStore } from './sqlite-workflow.store.ts';
import { WorkflowConfigurationService } from './workflow-configuration.service.ts';
import { WorkflowControlService } from './workflow-control.service.ts';
import {
  ConfigurableWorkflowEngineModule,
  WORKFLOW_ENGINE_OPTIONS
} from './workflow-engine.module-definition.ts';
import type { WorkflowEngineModuleOptions } from './workflow-engine.module-definition.ts';
import { WorkflowFailuresService } from './workflow-failures.service.ts';
import { WorkflowRetirementRepository } from './workflow-retirement.repository.ts';
import { WorkflowRetirementService } from './workflow-retirement.service.ts';
import { WorkflowSchedulesRepository } from './workflow-schedules.repository.ts';

/**
 * Durable workflows on the application database. `@Workflow()` classes are providers of their
 * feature module; their state, step results and timers live in SQLite and resume after a restart.
 * Import it once with `WorkflowEngineModule.forRoot()`.
 */
@Module({
  imports: [
    DiscoveryModule,
    WorkflowsModule.forRootAsync({
      inject: [Clock, WORKFLOW_ENGINE_OPTIONS],
      useFactory: (clock: Clock, options: WorkflowEngineModuleOptions) => ({
        ...options,
        clock: { now: () => clock.now() }
      })
    })
  ],
  providers: [
    SqliteWorkflowStore,
    WorkflowSchedulesRepository,
    AgentProgressRepository,
    WorkflowRetirementRepository,
    WorkflowControlService,
    WorkflowConfigurationService,
    WorkflowFailuresService,
    WorkflowRetirementService,
    AgentProgressService
  ],
  exports: [
    WORKFLOW_ENGINE_OPTIONS,
    WorkflowControlService,
    WorkflowConfigurationService,
    WorkflowRetirementService,
    AgentProgressService
  ]
})
export class WorkflowEngineModule extends ConfigurableWorkflowEngineModule {}

export { exhausted, outcome, settled, unavailable } from './step-outcome.ts';
export type { StepOutcome } from './step-outcome.ts';

export { executionStatus } from './execution-status.ts';
