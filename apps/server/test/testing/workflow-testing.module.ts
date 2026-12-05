import { Global, Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';

import type { OutboxModuleOptions } from '../../src/core/outbox/outbox.module-definition.ts';
import { OutboxModule } from '../../src/core/outbox/outbox.module.ts';
import type { WorkflowEngineModuleOptions } from '../../src/core/workflows/workflow-engine.module-definition.ts';
import { WorkflowEngineModule } from '../../src/core/workflows/workflow-engine.module.ts';

/** Supplies the durable workflow engine and outbox to a scoped Nest TestingModule. */
@Global()
@Module({})
export class WorkflowTestingModule {
  static forRoot(
    workflows: WorkflowEngineModuleOptions = {},
    outbox: OutboxModuleOptions = {}
  ): DynamicModule {
    return {
      module: WorkflowTestingModule,
      imports: [WorkflowEngineModule.forRoot(workflows), OutboxModule.forRoot(outbox)],
      exports: [WorkflowEngineModule, OutboxModule]
    };
  }
}
