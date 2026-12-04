import { Global, Module } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { Clock } from '../../clock/clock.service.ts';
import { StudyConfigModule } from '../../config/config.module.ts';
import { DatabaseModule } from '../../database/database.module.ts';
import { OutboxModule } from '../../outbox/outbox.module.ts';
import { WorkflowEngineModule } from '../workflow-engine.module.ts';

export interface CoreApp {
  readonly path: string;
  get<T>(token: Type<T>): T;
  close(): Promise<void>;
}

/** A fresh database path; `removeDatabase` deletes it with its journal files. */
export function temporaryDatabase(): string {
  const directory = (Bun.env.TMPDIR ?? '/tmp').replace(/\/$/, '');

  return `${directory}/study-${crypto.randomUUID()}.sqlite`;
}

export async function removeDatabase(path: string): Promise<void> {
  for (const file of [path, `${path}-wal`, `${path}-shm`, `${path}-journal`]) {
    const handle = Bun.file(file);

    if (await handle.exists()) await handle.delete();
  }
}

/**
 * The durable-work infrastructure and the given feature modules on the database at `path`,
 * initialized like the application: the worker and the outbox dispatcher start, and `close` stops
 * them through the same lifecycle hooks.
 */
export async function openCoreApp(
  path: string,
  imports: readonly Type<unknown>[]
): Promise<CoreApp> {
  @Global()
  @Module({
    imports: [
      StudyConfigModule.forRoot({ databasePath: path }),
      DatabaseModule,
      WorkflowEngineModule.forRoot({}),
      OutboxModule.forRoot({})
    ],
    providers: [Clock],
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
