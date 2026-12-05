import { Global, Module } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { Clock } from '../../clock/clock.service.ts';
import { studyConfig } from '../../config/study-options.ts';
import { DatabaseModule } from '../../database/database.module.ts';
import type { OutboxModuleOptions } from '../../outbox/outbox.module-definition.ts';
import { OutboxModule } from '../../outbox/outbox.module.ts';
import type { WorkflowEngineModuleOptions } from '../workflow-engine.module-definition.ts';
import { WorkflowEngineModule } from '../workflow-engine.module.ts';

export { temporaryDatabase, removeDatabase } from './database-files.ts';

export interface CoreApp {
  readonly path: string;
  get<T>(token: Type<T>): T;
  close(): Promise<void>;
}

interface CoreAppOptions {
  readonly clock?: Clock;
  readonly outbox?: OutboxModuleOptions;
  readonly workflows?: WorkflowEngineModuleOptions;
}

/**
 * The durable-work infrastructure and the given feature modules on the database at `path`,
 * initialized like the application: the worker and the outbox dispatcher start, and `close` stops
 * them through the same lifecycle hooks.
 */
export async function openCoreApp(
  path: string,
  imports: readonly Type<unknown>[],
  options: CoreAppOptions = {}
): Promise<CoreApp> {
  @Global()
  @Module({
    imports: [
      studyConfig({ databasePath: path }),
      DatabaseModule,
      WorkflowEngineModule.forRoot(options.workflows ?? {}),
      OutboxModule.forRoot(options.outbox ?? {})
    ],
    providers: [options.clock ? { provide: Clock, useValue: options.clock } : Clock],
    exports: [Clock, DatabaseModule, WorkflowEngineModule, OutboxModule]
  })
  class DurableWorkModule {}

  const module = await Test.createTestingModule({
    imports: [DurableWorkModule, ...imports]
  }).compile();

  module.useLogger(false);
  await module.init();

  let closed: Promise<void> | undefined;

  return {
    path,
    get: (token) => module.get(token, { strict: false }),
    close: () => (closed ??= module.close())
  };
}
