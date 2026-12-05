import { afterAll, beforeAll, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';

let app: TestApp;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(() => app.close());

test('workspace preferences refuse writes until the fault is lifted', async () => {
  const preferences = await app.client.settings.workspacePreferences({});

  {
    using _fault = app.rejectWorkspacePreferenceWrites();

    await expect(app.client.settings.saveWorkspacePreferences(preferences)).rejects.toBeDefined();
  }

  await expect(app.client.settings.saveWorkspacePreferences(preferences)).resolves.toBeDefined();
});
