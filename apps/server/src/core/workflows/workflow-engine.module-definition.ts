import { ConfigurableModuleBuilder } from '@nestjs/common';
import type { WorkflowsModuleOptions } from '@nestjs/workflows';

/** Engine settings; the clock and the SQLite store are always the application's own. */
export type WorkflowEngineModuleOptions = Pick<
  WorkflowsModuleOptions,
  'worker' | 'retry' | 'journal'
>;

export const {
  ConfigurableModuleClass: ConfigurableWorkflowEngineModule,
  MODULE_OPTIONS_TOKEN: WORKFLOW_ENGINE_OPTIONS
} = new ConfigurableModuleBuilder<WorkflowEngineModuleOptions>()
  .setClassMethodName('forRoot')
  .setFactoryMethodName('createWorkflowEngineOptions')
  .build();
