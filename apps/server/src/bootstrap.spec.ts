import { Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { expect, test } from 'vite-plus/test';

import { studyConfig } from '#core/config/study-options';
import { DatabaseModule } from '#core/database/database.module';
import { DatabaseService } from '#core/database/database.service';

import { spawnScopedProcess } from '../test/testing/support/process.ts';
import { temporaryTestDirectory } from '../test/testing/support/resources.ts';
import type { contract } from './api/contract.ts';
import { applicationOptions, listen } from './bootstrap.ts';

test.each(['provider construction', 'application bootstrap'] as const)(
  'can reopen the database after failure during %s',
  async (phase) => {
    await using directory = await temporaryTestDirectory();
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

test('exports Nest telemetry and keeps the desktop readiness channel separate from logs', async () => {
  const batches: string[] = [];

  await using collector = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const body = await request.bytes();

      batches.push(new TextDecoder().decode(Bun.gunzipSync(body)));

      return Response.json({});
    }
  });
  await using child = spawnScopedProcess([process.execPath, 'src/main.ts'], {
    cwd: Bun.fileURLToPath(new URL('../', import.meta.url)),
    env: {
      STUDY_DATABASE: ':memory:',
      STUDY_OBSERVE: '1',
      OBSERVE_ENDPOINT: collector.url.origin,
      OBSERVE_APP_KEY: '',
      OBSERVE_APP_SECRET: ''
    },
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe'
  });
  const stderr = new Response(child.stderr).text();
  const stdout = child.stdout.pipeThrough(new TextDecoderStream());
  let readiness = '';

  for await (const chunk of stdout.values({ preventCancel: true })) {
    readiness += chunk;

    if (readiness.includes('\n')) break;
  }

  const { url } = JSON.parse(readiness) as { url: string };
  const client: ContractRouterClient<typeof contract> = createORPCClient(
    new RPCLink({ url: `${url}/rpc` })
  );

  await expect(client.system.health({})).resolves.toMatchObject({ protocolVersion: 1 });
  const callback = await fetch(`${url}/auth/callback?extra=private-callback-value`);

  expect(callback.status).toBe(400);
  await callback.text();
  await child.stdin.end();
  expect(await child.exited).toBe(0);

  for await (const chunk of stdout) expect(chunk).toBe('');

  expect(await stderr).toContain('"message":"auth.callback.rejected"');
  const reported = batches.join('\n');

  expect(reported).toContain('"system.health"');
  expect(reported).toContain('auth.callback.rejected');
  expect(reported).not.toContain('private-callback-value');
});
