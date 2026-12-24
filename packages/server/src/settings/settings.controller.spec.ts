import type { TestingModule } from '@nestjs/testing';
import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database';
import { UsageService } from '#core/observability';
import { openSettingsModule } from '#test/settings-testing';

import { defaultAgentRules } from './entities/agent-rules.entity.ts';
import { LlmModel, LlmProvider } from './entities/llm-settings.entity.ts';
import { SettingsController } from './settings.controller.ts';

describe('SettingsController', () => {
  let module: TestingModule;
  let controller: SettingsController;

  beforeEach(async () => {
    module = await openSettingsModule();
    controller = module.get(SettingsController);
  });

  afterEach(() => module?.close());

  test('saves one model tier and leaves the other tiers intact', async () => {
    const before = await controller.llmSettings();
    const setup = { provider: LlmProvider.CHAT_GPT, model: LlmModel.SOL };

    await controller.saveModelTier({ tier: 'tiny', setup });

    expect(await controller.llmSettings()).toEqual({ ...before, tiny: setup });
  });

  test('reports usage scoped to the requested provider', async () => {
    const usage = module.get(UsageService);

    await usage.record({
      provider: 'chatgpt',
      agent: 'tutor',
      model: 'gpt-6-luna',
      runId: 'first-run',
      usage: { inputTokens: 25, outputTokens: 4 }
    });
    await usage.record({
      provider: 'anthropic',
      agent: 'tutor',
      model: 'claude-haiku-5',
      runId: 'second-run',
      usage: { inputTokens: 300, outputTokens: 50 }
    });

    expect(await controller.usage({ days: 1, provider: 'chatgpt' })).toMatchObject({
      totals: { requests: 1, runs: 1, input: 25, output: 4 },
      models: [{ key: 'gpt-6-luna', provider: 'chatgpt' }]
    });
  });
});

describe('SettingsController over oRPC', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(() => app.close());

  test('workspace preferences refuse writes until the fault is lifted', async () => {
    const preferences = await app.client.settings.workspacePreferences({});

    {
      await using _fault = await app.rejectWorkspacePreferenceWrites();

      await expect(app.client.settings.saveWorkspacePreferences(preferences)).rejects.toBeDefined();
    }

    await expect(app.client.settings.saveWorkspacePreferences(preferences)).resolves.toBeDefined();
  });

  test('available models answer for one provider and classify what they cannot list', async () => {
    const { client } = app;

    await expect(client.settings.availableModels({ provider: 'anthropic' })).rejects.toMatchObject({
      kind: 'auth'
    });
    await expect(client.settings.availableModels({ provider: 'nobody' })).rejects.toMatchObject({
      kind: 'invalid_input'
    });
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
    await app
      .get(DatabaseService)
      .transaction([], async (tx) =>
        tx.run(
          sql`CREATE TRIGGER reject_review BEFORE INSERT ON preferences WHEN NEW.scope = 'review' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
        )
      );
    await expect(client.settings.saveReviewSettings({ newCardsPerDay: 44 })).rejects.toBeDefined();
    expect((await client.settings.reviewSettings({})).newCardsPerDay).toBe(33);
    expect((await client.settings.appSettings({})).zoomPercent).toBe(100);
  });
});
