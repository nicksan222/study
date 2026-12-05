import { defaultAgentRules } from '@study/contracts';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { sql } from '../core/database/index.ts';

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

test('procedures expose typed settings and leave a failed save unapplied', async () => {
  const { client } = app;

  expect((await client.settings.usage({ days: 30 })).totals.requests).toBe(0);
  expect(await client.settings.agentRules({})).toStrictEqual(defaultAgentRules);
  await client.settings.saveReviewSettings({ newCardsPerDay: 33 });
  expect((await client.settings.reviewSettings({})).newCardsPerDay).toBe(33);
  await expect(client.settings.saveReviewSettings({ newCardsPerDay: -1 })).rejects.toMatchObject({
    kind: 'invalid_input'
  });
  app
    .get(DatabaseService)
    .transaction([], (tx) =>
      tx.orm.run(
        sql`CREATE TRIGGER reject_review BEFORE INSERT ON preferences WHEN NEW.scope = 'review' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
      )
    );
  await expect(client.settings.saveReviewSettings({ newCardsPerDay: 44 })).rejects.toBeDefined();
  expect((await client.settings.reviewSettings({})).newCardsPerDay).toBe(33);
  expect((await client.settings.appSettings({})).zoomPercent).toBe(100);
});
