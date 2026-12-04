import type { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { configureApp } from '../../../bootstrap.ts';
import { CoreModule } from '../../core.module.ts';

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
 * The core infrastructure and the given feature modules on the database at `path`, initialized
 * like the application: the worker and the outbox dispatcher start, and `close` stops them.
 */
export async function openCoreApp(
  path: string,
  imports: readonly Type<unknown>[]
): Promise<CoreApp> {
  const module = await Test.createTestingModule({
    imports: [CoreModule.forRoot({ databasePath: path }), ...imports]
  }).compile();
  const app: INestApplication = module.createNestApplication({
    logger: false,
    abortOnError: false
  });

  await configureApp(app).init();

  let closed: Promise<void> | undefined;

  return {
    path,
    get: (token) => app.get(token),
    close: () => (closed ??= app.close())
  };
}
