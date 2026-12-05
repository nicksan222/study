import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';

import { createTestApp } from './testing/create-test-app.ts';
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
