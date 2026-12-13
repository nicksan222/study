import type { TestingModule } from '@nestjs/testing';
import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { createFakeTurso, readDatabaseImage } from '@study/server/testing/support';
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

describe('uploading the library to a Turso database over oRPC', () => {
  const token = 'fixture-turso-token';
  const apiKey = 'fixture-provider-key';
  const url = 'https://study-org.turso.io';
  const sha256 = (bytes: Uint8Array) => new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
  const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

  /** A connected library with a stored AI credential, large enough to need several chunks. */
  async function connectedLibrary() {
    let turso = await createFakeTurso(token);
    const app = await createTestApp({
      fetch: (input, init) => turso.handle(new Request(input, init))
    });

    await app.client.settings.connectTurso({ url, token });
    await app.client.auth.saveApiKey({ provider: 'groq', apiKey });
    app
      .get(DatabaseService)
      .transaction([], (tx) =>
        tx.orm.run(
          sql`INSERT INTO preferences (scope, key, value) VALUES ('padding', 'fill', json_quote(hex(randomblob(400000))))`
        )
      );

    return {
      app,
      get turso() {
        return turso;
      },
      replaceRemote: (next: typeof turso) => (turso = next),
      [Symbol.asyncDispose]: () => app.close()
    };
  }

  test('uploads the sanitized library in several chunks and records the upload', async () => {
    await using library = await connectedLibrary();
    const { client } = library.app;
    const exported = await client.system.exportLibrary({});
    const upload = await client.settings.uploadToTurso({});
    const remote = library.turso.snapshot();

    expect(remote).toMatchObject({ revision: upload.revision, bytes: BigInt(exported.length) });
    expect(Number(remote?.chunks)).toBeGreaterThan(1);
    expect(library.turso.pipelines).toBeGreaterThan(Number(remote?.chunks) + 1);
    expect(remote?.sha256).toBe(sha256(exported));
    expect(sha256(remote!.image)).toBe(sha256(exported));
    expect(remote?.storedChunks).toBe(Number(remote?.chunks));
    expect(text(remote!.image)).not.toContain(token);
    expect(text(remote!.image)).not.toContain(apiKey);
    expect((await readDatabaseImage(remote!.image)).integrity).toEqual(['ok']);
    expect(await client.settings.storageSettings({})).toStrictEqual({
      mode: 'turso',
      url,
      lastUpload: upload
    });
  });

  test('an interrupted upload keeps the previous complete snapshot', async () => {
    await using library = await connectedLibrary();
    const { client } = library.app;
    const first = await client.settings.uploadToTurso({});
    const before = library.turso.snapshot();

    // The tables and the first chunk arrive, then the connection drops.
    library.turso.failFrom(library.turso.pipelines + 3);
    await expect(client.settings.uploadToTurso({})).rejects.toMatchObject({ kind: 'transient' });

    const after = library.turso.snapshot();

    expect(after?.revision).toBe(first.revision);
    expect(sha256(after!.image)).toBe(before?.sha256);
    expect(await client.settings.storageSettings({})).toMatchObject({ lastUpload: first });

    library.turso.failFrom(Infinity);
    const second = await client.settings.uploadToTurso({});
    const current = library.turso.snapshot();

    expect(current?.revision).toBe(second.revision);
    expect(current?.storedChunks).toBe(Number(current?.chunks));
    expect(sha256(current!.image)).toBe(current?.sha256);
  });

  test('a rejected token fails as auth without naming the token', async () => {
    await using library = await connectedLibrary();

    library.replaceRemote(await createFakeTurso('rotated-token'));
    const failure = await library.app.client.settings.uploadToTurso({}).catch((error) => error);

    expect(failure).toMatchObject({ kind: 'auth' });
    expect(JSON.stringify(failure)).not.toContain(token);
    expect(library.turso.snapshot()).toBeUndefined();
    expect(await library.app.client.settings.storageSettings({})).not.toHaveProperty('lastUpload');
  });

  test('a library without a connected database cannot upload', async () => {
    await using app = await createTestApp({
      fetch: () => Promise.reject(new Error('no request expected'))
    });

    await expect(app.client.settings.uploadToTurso({})).rejects.toMatchObject({ kind: 'config' });
    await app.client.settings.saveStorageSettings({ mode: 'local' });
    await expect(app.client.settings.uploadToTurso({})).rejects.toMatchObject({ kind: 'config' });
  });
});
