import { Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { spawnScopedProcess } from '@study/testing/process';
import { temporaryDirectory } from '@study/testing/resources';
import { expect, test } from 'vite-plus/test';

import { applicationOptions, listen } from './bootstrap.ts';
import { studyConfig } from './core/config/study-options.ts';
import { DatabaseModule } from './core/database/database.module.ts';
import { DatabaseService } from './core/database/database.service.ts';

test.each(['provider construction', 'application bootstrap'] as const)(
  'can reopen the database after failure during %s',
  async (phase) => {
    await using directory = await temporaryDirectory();
    const databasePath = directory.path + '/study.sqlite';
    const failure = new Error('provider failed');

    @Module({ imports: [studyConfig({ databasePath }), DatabaseModule], exports: [DatabaseModule] })
    class StorageModule {}

    @Module({
      imports: [StorageModule],
      providers: [
        {
          provide: 'FAILING_PROVIDER',
          inject: [DatabaseService],
          useFactory: (database: DatabaseService) => {
            if (phase === 'provider construction') throw failure;

            return {
              onApplicationBootstrap() {
                database.revisions();

                throw failure;
              }
            };
          }
        }
      ]
    })
    class FailingModule {}

    async function start(module: typeof StorageModule) {
      const testingModule = await Test.createTestingModule({ imports: [module] }).compile();

      return listen(testingModule.createNestApplication(applicationOptions));
    }

    await expect(start(FailingModule)).rejects.toBe(failure);

    const server = await start(StorageModule);

    try {
      expect(server.app.get(DatabaseService).revisions().generation).toBeTruthy();
    } finally {
      await server.close();
    }
  }
);

test('runs shutdown when the parent closes its pipes before readiness', async () => {
  await using child = spawnScopedProcess(
    [
      process.execPath,
      '-e',
      `import { announceServer } from './src/bootstrap.ts';
       await new Promise((resolve) => process.stdin.once('data', resolve));
       announceServer({ url: 'http://127.0.0.1:1234' }, async () => {
         process.stderr.write('closed');
       });`
    ],
    {
      cwd: Bun.fileURLToPath(new URL('../', import.meta.url)),
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'pipe'
    }
  );

  await child.stdout.cancel();
  child.stdin.write('announce');
  await child.stdin.end();

  expect(await child.exited).toBe(0);
  expect(await new Response(child.stderr).text()).toBe('closed');
});
