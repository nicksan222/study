import type { TestingModule } from '@nestjs/testing';
import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { sql } from '#core/database/index';
import { UsageService } from '#core/observability/usage.service';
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
    const before = controller.llmSettings();
    const setup = { provider: LlmProvider.CHAT_GPT, model: LlmModel.SOL };

    await controller.saveModelTier({ tier: 'tiny', setup });

    expect(controller.llmSettings()).toEqual({ ...before, tiny: setup });
  });

  test('reports usage scoped to the requested provider', () => {
    const usage = module.get(UsageService);

    usage.record({
      provider: 'chatgpt',
      agent: 'tutor',
      model: 'gpt-6-luna',
      runId: 'first-run',
      usage: { inputTokens: 25, outputTokens: 4 }
    });
    usage.record({
      provider: 'anthropic',
      agent: 'tutor',
      model: 'claude-haiku-5',
      runId: 'second-run',
      usage: { inputTokens: 300, outputTokens: 50 }
    });

    expect(controller.usage({ days: 1, provider: 'chatgpt' })).toMatchObject({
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
});

describe('connecting a Turso database over oRPC', () => {
  const token = 'fixture-turso-token';
  const pipeline = {
    requests: [{ type: 'execute', stmt: { sql: 'SELECT 1' } }, { type: 'close' }]
  };

  test('verifies the credentials before saving and keeps the token out of reads and exports', async () => {
    const requests: unknown[] = [];
    await using turso = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: async (request) => {
        const authorization = request.headers.get('authorization');

        requests.push({
          path: new URL(request.url).pathname,
          authorization,
          body: await request.json()
        });

        if (authorization === 'Bearer unavailable') return new Response(null, { status: 503 });

        return authorization === `Bearer ${token}`
          ? Response.json({ baton: null, results: [{ type: 'ok' }, { type: 'ok' }] })
          : new Response(null, { status: 401 });
      }
    });
    await using app = await createTestApp();
    const { client } = app;
    const url = turso.url.href;
    const tokenRows = () =>
      app
        .get(DatabaseService)
        .read((tx) => tx.orm.all(sql`SELECT 1 FROM preferences WHERE value LIKE ${`%${token}%`}`))
        .length;

    for (const [input, kind] of [
      [{ url, token: 'rejected' }, 'auth'],
      [{ url, token: 'unavailable' }, 'transient'],
      [{ url: 'http://127.0.0.1:1', token }, 'transient'],
      [{ url: 'http://db.example.com', token }, 'invalid_input'],
      [{ url: 'ftp://db.example.com', token }, 'invalid_input'],
      [{ url, token: ' ' }, 'invalid_input']
    ] as const)
      await expect(client.settings.connectTurso(input)).rejects.toMatchObject({ kind });

    expect(await client.settings.storageSettings({})).toStrictEqual({ mode: null });
    expect(tokenRows()).toBe(0);

    await client.settings.connectTurso({ url, token });

    expect(requests.at(-1)).toStrictEqual({
      path: '/v2/pipeline',
      authorization: `Bearer ${token}`,
      body: pipeline
    });
    expect(await client.settings.storageSettings({})).toStrictEqual({
      mode: 'turso',
      url: turso.url.origin
    });
    expect(tokenRows()).toBe(1);
    const library = await client.system.exportLibrary({});

    expect(new TextDecoder().decode(library)).not.toContain(token);
    expect(tokenRows()).toBe(1);
  });

  test('a libsql URL is verified over HTTPS on its host', async () => {
    const requests: string[] = [];
    await using app = await createTestApp({
      fetch: async (input, init) => {
        requests.push(`${init?.method} ${String(input)}`);

        return Response.json({ results: [{ type: 'ok' }] });
      }
    });

    await app.client.settings.connectTurso({ url: 'libsql://study-org.turso.io', token });

    expect(requests).toStrictEqual(['POST https://study-org.turso.io/v2/pipeline']);
    expect(await app.client.settings.storageSettings({})).toStrictEqual({
      mode: 'turso',
      url: 'https://study-org.turso.io'
    });
  });
});
