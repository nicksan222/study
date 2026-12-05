import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';

import { temporaryDatabase, removeDatabase } from '../src/core/workflows/testing/database-files.ts';
import { createTestApp, TestClock } from './testing/create-test-app.ts';
import type { TestApp } from './testing/create-test-app.ts';

let app: TestApp;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(() => app.close());

describe('every procedure group answers over HTTP', () => {
  test.each([
    ['auth', () => app.client.auth.status({})],
    ['integrations', () => app.client.integrations.providers({})],
    ['notes', () => app.client.notes.count({})],
    ['projects', () => app.client.projects.list({ limit: 1 })],
    ['recordings', () => app.client.recordings.list({ limit: 1 })],
    ['settings', () => app.client.settings.workspacePreferences({})],
    ['themes', () => app.client.themes.selectedTheme({})],
    ['voice', () => app.client.voice.status({})],
    ['workflows', () => app.client.workflows.executions({ limit: 1 })]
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
