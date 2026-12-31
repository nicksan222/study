import { Test } from '@nestjs/testing';
import { createStudyClient } from '@study/server/api';
import type { StudyClient } from '@study/server/api';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';

import { AppModule } from '#app';
import { BunModule } from '#bun';
import { removeDatabase, temporaryDatabase } from '#test/database-files';

import { applicationOptions, listen } from '../src/bootstrap.ts';
import type { StudyServer } from '../src/bootstrap.ts';
import { createTestApp, TestClock } from './testing/create-test-app.ts';

let app: StudyServer;

let client: StudyClient;

const databasePath = temporaryDatabase();

beforeAll(async () => {
  const module = await Test.createTestingModule({
    imports: [AppModule.forRoot({ databasePath }, BunModule)]
  }).compile();

  app = await listen(module.createNestApplication(applicationOptions));
  client = createStudyClient({ url: app.url });
});

afterAll(async () => {
  try {
    await app?.close();
  } finally {
    await removeDatabase(databasePath);
  }
});

describe('every procedure group answers over HTTP', () => {
  test.each([
    ['auth', () => client.auth.status({})],
    ['integrations', () => client.integrations.providers({})],
    ['notes', () => client.notes.count({})],
    ['projects', () => client.projects.list({ limit: 1 })],
    ['recordings', () => client.recordings.list({ limit: 1 })],
    ['settings', () => client.settings.workspacePreferences({})],
    ['shorts', () => client.shorts.list({ limit: 1 })],
    ['sources', () => client.sources.conversionStrategies({})],
    ['system', () => client.system.health({})],
    ['themes', () => client.themes.selectedTheme({})],
    ['voice', () => client.voice.status({})],
    ['workflows', () => client.workflows.executions({ limit: 1 })]
  ] as const)('%s', async (_group, call) => {
    await expect(call()).resolves.toBeDefined();
  });
});

describe('test application database ownership', () => {
  test('failed startup cleans up an owned database', async () => {
    let fail = false;
    const clock = Object.assign(new TestClock(), {
      onApplicationBootstrap() {
        if (fail) throw new Error('test startup failure');
      }
    });
    await using original = await createTestApp({ clock });

    fail = true;
    await expect(original.reopen()).rejects.toThrow('test startup failure');
    expect(await Bun.file(original.databasePath).exists()).toBe(false);
  });

  test('a rejected listener preserves a supplied database', async () => {
    const path = temporaryDatabase();
    const port = Number(new URL(app.url).port);

    try {
      await expect(createTestApp({ databasePath: path, port })).rejects.toMatchObject({
        code: 'EADDRINUSE'
      });
      expect(await Bun.file(path).exists()).toBe(true);
    } finally {
      await removeDatabase(path);
    }
  });

  test('reopen transfers cleanup to the live application', async () => {
    await using original = await createTestApp();
    const path = original.databasePath;

    {
      const transfer = original.reopen();

      expect(original.reopen()).toBe(transfer);
      await using reopened = await transfer;

      await original.close();
      expect(reopened.databasePath).toBe(path);
      expect(await Bun.file(path).exists()).toBe(true);
      await reopened.close();
      await expect(reopened.reopen()).rejects.toThrow('closed test application');
    }

    expect(await Bun.file(path).exists()).toBe(false);
  });
});
