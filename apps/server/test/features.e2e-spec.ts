import { noteIdSchema } from '@study/contracts';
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
    ['materials', () => app.client.materials.count({})],
    ['notes', () => app.client.notes.count({})],
    ['pages', () => app.client.pages.count({})],
    ['projects', () => app.client.projects.list({ limit: 1 })],
    ['recordings', () => app.client.recordings.list({ limit: 1 })],
    ['settings', () => app.client.settings.workspacePreferences({})],
    ['sources', () => app.client.sources.conversionStrategies({})],
    ['system', () => app.client.system.health({})],
    ['themes', () => app.client.themes.selectedTheme({})],
    ['voice', () => app.client.voice.status({})],
    ['workflows', () => app.client.workflows.executions({ limit: 1 })]
  ] as const)('%s', async (_group, call) => {
    await expect(call()).resolves.toBeDefined();
  });

  test('learning', async () => {
    const project = await app.client.projects.create({ name: 'Biology' });

    await expect(app.client.learning.practice({ projectId: project.id })).resolves.toBeDefined();
  });
});

test('a procedure that needs a ChatGPT account refuses without one', async () => {
  await expect(
    app.client.notes.mergeNotes({
      noteIds: [noteIdSchema.parse(1n), noteIdSchema.parse(2n)],
      intentKey: 'merge'
    })
  ).rejects.toMatchObject({ kind: 'auth' });
});
