import { afterAll, beforeAll, expect, test } from 'vite-plus/test';

import { createTestApp } from './testing/create-test-app.ts';
import type { TestApp } from './testing/create-test-app.ts';

let app: TestApp;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(() => app.close());

test('an unreadable row fails its reads until the fault is lifted', async () => {
  const project = await app.client.projects.create({ name: 'Biology' });

  {
    using _fault = app.failRowReads('projects', project.id);

    await expect(app.client.projects.list({ limit: 10 })).rejects.toBeDefined();
  }

  await expect(app.client.projects.list({ limit: 10 })).resolves.toBeDefined();
});

test('workspace preferences refuse writes until the fault is lifted', async () => {
  const preferences = await app.client.settings.workspacePreferences({});

  {
    using _fault = app.rejectWorkspacePreferenceWrites();

    await expect(app.client.settings.saveWorkspacePreferences(preferences)).rejects.toBeDefined();
  }

  await expect(app.client.settings.saveWorkspacePreferences(preferences)).resolves.toBeDefined();
});
