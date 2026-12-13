import type { TestingModule } from '@nestjs/testing';
import { createTestApp, TestClock } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { createFakeTurso, readDatabaseImage } from '@study/server/testing/support';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { sql } from '#core/database/index';
import type { Fetch } from '#core/http/http-fetch.service';
import { UsageService } from '#core/observability/usage.service';
import { openSettingsModule } from '#test/settings-testing';

import { defaultAgentRules } from './entities/agent-rules.entity.ts';
import { LlmModel, LlmProvider } from './entities/llm-settings.entity.ts';
import type { TursoSync, TursoUpload } from './entities/storage-settings.entity.ts';
import { SettingsController } from './settings.controller.ts';
import { downloadTursoSnapshot } from './support/turso-snapshot.ts';
import { TursoSyncService } from './turso-sync.service.ts';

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
    requests: [
      {
        type: 'execute',
        stmt: {
          sql: "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = 'study_snapshot'"
        }
      },
      { type: 'close' }
    ]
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

const token = 'fixture-turso-token';

const url = 'https://study-org.turso.io';

/** Device A uploads a library with a sentinel subject to a fake Turso database. */
async function uploadedRemote() {
  const turso = await createFakeTurso(token);
  await using first = await createTestApp({
    fetch: (input, init) => turso.handle(new Request(input, init))
  });

  await first.client.settings.connectTurso({ url, token });
  await first.client.projects.create({ name: 'Uploaded sentinel' });
  first
    .get(DatabaseService)
    .transaction([], (tx) =>
      tx.orm.run(
        sql`INSERT INTO preferences (scope, key, value) VALUES ('padding', 'fill', json_quote(hex(randomblob(400000))))`
      )
    );

  return { turso, upload: await first.client.settings.uploadToTurso({}) };
}

type FakeTurso = Awaited<ReturnType<typeof createFakeTurso>>;

/** Device B, connected to the same database, with a library of its own. */
async function secondDevice(turso: FakeTurso, fetch?: Fetch) {
  const app = await createTestApp({
    fetch: fetch ?? ((input, init) => turso.handle(new Request(input, init)))
  });

  await app.client.settings.connectTurso({ url, token });
  await app.client.projects.create({ name: 'Replaced sentinel' });

  return app;
}

const subjects = async (app: TestApp) =>
  (await app.client.projects.list({ limit: 10 })).items.map((project) => project.name);

/** This device still holds its own library and connection, with nothing staged. */
async function unchanged(app: TestApp) {
  expect(await subjects(app)).toEqual(['Replaced sentinel']);
  expect(await app.client.settings.storageSettings({})).toStrictEqual({ mode: 'turso', url });
}

describe('uploading the library to a Turso database over oRPC', () => {
  const apiKey = 'fixture-provider-key';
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
    library.turso.failFrom(library.turso.pipelines + 4);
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

describe('downloading the library from a Turso database over oRPC', () => {
  test('connecting reports whether the database already holds a library', async () => {
    const empty = await createFakeTurso(token);
    await using fresh = await createTestApp({
      fetch: (input, init) => empty.handle(new Request(input, init))
    });

    expect(await fresh.client.settings.connectTurso({ url, token })).toStrictEqual({
      hasLibrary: false
    });
    expect(empty.pipelines).toBe(1);
    // The tables of an upload that stopped before its snapshot was recorded hold no library.
    empty.run(
      'CREATE TABLE study_snapshot (id INTEGER PRIMARY KEY, revision TEXT, bytes INTEGER, sha256 TEXT, chunks INTEGER, created_at_ms INTEGER)'
    );
    expect(await fresh.client.settings.connectTurso({ url, token })).toStrictEqual({
      hasLibrary: false
    });

    const { turso } = await uploadedRemote();
    await using second = await createTestApp({
      fetch: (input, init) => turso.handle(new Request(input, init))
    });

    expect(await second.client.settings.connectTurso({ url, token })).toStrictEqual({
      hasLibrary: true
    });
  });

  test('downloads the uploaded library intact, with the revision this device records', async () => {
    const { turso, upload } = await uploadedRemote();
    const fetch: Fetch = (input, init) => turso.handle(new Request(input, init));
    const downloaded = await downloadTursoSnapshot({ fetch, origin: url, token });

    expect(downloaded.upload).toStrictEqual(upload);
    expect(downloaded.image).toStrictEqual(turso.snapshot()?.image);
    expect(await readDatabaseImage(downloaded.image)).toStrictEqual({
      integrity: ['ok'],
      projects: ['Uploaded sentinel']
    });
  });

  test('a host that cannot stage a library fails as unsupported and keeps its own', async () => {
    const { turso } = await uploadedRemote();
    await using second = await secondDevice(turso);

    await expect(second.client.settings.downloadFromTurso({})).rejects.toMatchObject({
      kind: 'unsupported'
    });
    await unchanged(second);
  });

  test('a database without an uploaded library fails as not found', async () => {
    const turso = await createFakeTurso(token);
    await using second = await secondDevice(turso);

    await expect(second.client.settings.downloadFromTurso({})).rejects.toMatchObject({
      kind: 'not_found'
    });
    // The tables of an upload that stopped before its snapshot was recorded.
    turso.run(
      'CREATE TABLE study_snapshot (id INTEGER PRIMARY KEY, revision TEXT, bytes INTEGER, sha256 TEXT, chunks INTEGER, created_at_ms INTEGER)'
    );
    await expect(second.client.settings.downloadFromTurso({})).rejects.toMatchObject({
      kind: 'not_found'
    });
    await unchanged(second);
  });

  test.each([
    ['a different checksum', `UPDATE study_snapshot SET sha256 = '${'0'.repeat(64)}'`],
    ['a different size', 'UPDATE study_snapshot SET bytes = bytes + 1']
  ])('a snapshot with %s fails as invalid and stages nothing', async (_case, change) => {
    const { turso } = await uploadedRemote();
    await using second = await secondDevice(turso);

    turso.run(change);
    await expect(second.client.settings.downloadFromTurso({})).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    await unchanged(second);
  });

  test('a snapshot larger than a library may be is refused before any chunk is read', async () => {
    const { turso } = await uploadedRemote();
    await using second = await secondDevice(turso);

    turso.run(`UPDATE study_snapshot SET bytes = ${64 * 1024 * 1024 + 1}`);
    const before = turso.pipelines;

    await expect(second.client.settings.downloadFromTurso({})).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    // The existence check and the snapshot row, but no chunk.
    expect(turso.pipelines - before).toBe(2);
    await unchanged(second);
  });

  test('a new upload that replaces the chunks mid-download fails as transient', async () => {
    const { turso } = await uploadedRemote();
    let chunkReads = 0;
    await using second = await secondDevice(turso, async (input, init) => {
      const response = await turso.handle(new Request(input, init));

      // Another device's upload completes and removes this revision after the first chunk.
      if (String(init?.body).includes('FROM study_snapshot_chunk') && ++chunkReads === 1) {
        turso.run(`UPDATE study_snapshot SET revision = '${crypto.randomUUID()}'`);
        turso.run('DELETE FROM study_snapshot_chunk');
      }

      return response;
    });

    await expect(second.client.settings.downloadFromTurso({})).rejects.toMatchObject({
      kind: 'transient'
    });
    expect(chunkReads).toBe(2);
    await unchanged(second);
  });

  test('a rejected token fails as auth without naming the token', async () => {
    const { turso } = await uploadedRemote();
    let remote = turso;
    await using second = await secondDevice(turso, (input, init) =>
      remote.handle(new Request(input, init))
    );

    remote = await createFakeTurso('rotated-token');
    const failure = await second.client.settings.downloadFromTurso({}).catch((error) => error);

    expect(failure).toMatchObject({ kind: 'auth' });
    expect(JSON.stringify(failure)).not.toContain(token);
  });

  test('a library without a connected database cannot download', async () => {
    await using app = await createTestApp({
      fetch: () => Promise.reject(new Error('no request expected'))
    });

    await expect(app.client.settings.downloadFromTurso({})).rejects.toMatchObject({
      kind: 'config'
    });
  });
});

describe('uploading over a library this device has not downloaded', () => {
  const chunkWrite = 'INSERT INTO study_snapshot_chunk';

  /** Records the remote's upload as this device's own, as a downloaded library starts. */
  function recordDownload(app: TestApp, upload: TursoUpload) {
    app
      .get(DatabaseService)
      .transaction([], (tx) =>
        tx.orm.run(
          sql`INSERT OR REPLACE INTO preferences (scope, key, value) VALUES ('storage', 'lastUpload', ${JSON.stringify(upload)})`
        )
      );
  }

  /** Another device's upload completes: its library becomes current under a new revision. */
  function anotherUpload(turso: FakeTurso) {
    const revision = crypto.randomUUID();

    turso.run(
      `INSERT INTO study_snapshot_chunk SELECT '${revision}', position, data FROM study_snapshot_chunk WHERE revision = (SELECT revision FROM study_snapshot WHERE id = 1)`
    );
    turso.run(`UPDATE study_snapshot SET revision = '${revision}'`);

    return revision;
  }

  const remoteSubjects = async (turso: FakeTurso) =>
    (await readDatabaseImage(turso.snapshot()!.image)).projects;

  test('fails as a conflict before sending any chunk, keeping the other upload', async () => {
    const { turso, upload } = await uploadedRemote();
    const bodies: string[] = [];
    await using second = await secondDevice(turso, (input, init) => {
      bodies.push(String(init?.body));

      return turso.handle(new Request(input, init));
    });
    const before = turso.snapshot();

    await expect(second.client.settings.uploadToTurso({})).rejects.toMatchObject({
      kind: 'invalid_input',
      reason: 'turso.upload_conflict'
    });
    expect(bodies.filter((body) => body.includes(chunkWrite))).toEqual([]);
    expect(turso.snapshot()).toMatchObject({
      revision: upload.revision,
      sha256: before?.sha256,
      storedChunks: before?.storedChunks
    });
    expect(await remoteSubjects(turso)).toEqual(['Uploaded sentinel']);
    await unchanged(second);
  });

  test('replaces the other upload once overwriting is confirmed', async () => {
    const { turso } = await uploadedRemote();
    await using second = await secondDevice(turso);
    const upload = await second.client.settings.uploadToTurso({ overwrite: true });

    expect(turso.snapshot()).toMatchObject({ revision: upload.revision });
    expect(await remoteSubjects(turso)).toEqual(['Replaced sentinel']);
    expect(await second.client.settings.storageSettings({})).toStrictEqual({
      mode: 'turso',
      url,
      lastUpload: upload
    });
  });

  test('a device that downloaded the current upload replaces it without a conflict', async () => {
    const { turso, upload } = await uploadedRemote();
    await using second = await secondDevice(turso);

    recordDownload(second, upload);
    const next = await second.client.settings.uploadToTurso({});

    expect(turso.snapshot()).toMatchObject({ revision: next.revision });
    expect(await remoteSubjects(turso)).toEqual(['Replaced sentinel']);
  });

  test('tables left by an unfinished first upload hold no upload to conflict with', async () => {
    const turso = await createFakeTurso(token);
    await using second = await secondDevice(turso);

    turso.run(
      'CREATE TABLE study_snapshot (id INTEGER PRIMARY KEY, revision TEXT, bytes INTEGER, sha256 TEXT, chunks INTEGER, created_at_ms INTEGER)'
    );
    const upload = await second.client.settings.uploadToTurso({});

    expect(turso.snapshot()).toMatchObject({ revision: upload.revision });
  });

  test.each([false, true])(
    'another upload completing first fails the switch and stays current (overwrite: %s)',
    async (overwrite) => {
      const { turso, upload } = await uploadedRemote();
      let other: string | undefined;
      await using second = await secondDevice(turso, (input, init) => {
        // The other device finishes after this upload read the revision and began sending chunks.
        if (!other && String(init?.body).includes(chunkWrite)) other = anotherUpload(turso);

        return turso.handle(new Request(input, init));
      });

      if (!overwrite) recordDownload(second, upload);

      await expect(second.client.settings.uploadToTurso({ overwrite })).rejects.toMatchObject({
        kind: 'transient'
      });
      expect(other).toBeDefined();
      expect(turso.snapshot()).toMatchObject({ revision: other });
      expect(turso.snapshot()?.storedChunks).toBe(Number(turso.snapshot()?.chunks));
      expect(await remoteSubjects(turso)).toEqual(['Uploaded sentinel']);
      expect(await second.client.settings.storageSettings({})).toStrictEqual({
        mode: 'turso',
        url,
        ...(overwrite ? {} : { lastUpload: upload })
      });
    }
  );

  describe('after this device published an upload it never recorded', () => {
    const pointerSwitch = 'INSERT INTO study_snapshot (id';

    /**
     * A connected library whose pointer switches can fail: `lost` applies the switch and then
     * drops the reply, as a closed app or a lost connection would; `unsent` drops the request.
     */
    async function faultyLibrary(turso: FakeTurso) {
      const fault: { next?: 'lost' | 'unsent' } = {};
      const app = await createTestApp({
        fetch: async (input, init) => {
          const request = new Request(input, init);
          const failing = fault.next && String(init?.body).includes(pointerSwitch);
          const kind = fault.next;

          if (failing) delete fault.next;

          if (failing && kind === 'unsent') return new Response(null, { status: 503 });

          const response = await turso.handle(request);

          return failing ? new Response(null, { status: 503 }) : response;
        }
      });

      await app.client.settings.connectTurso({ url, token });

      /** Uploads with the next pointer switch failing as `kind`; resolves once it has failed. */
      const failUpload = async (kind: 'lost' | 'unsent') => {
        fault.next = kind;
        await expect(app.client.settings.uploadToTurso({})).rejects.toMatchObject({
          kind: 'transient'
        });
      };

      return { app, failUpload, [Symbol.asyncDispose]: () => app.close() };
    }

    test('the next upload replaces it without a conflict', async () => {
      const turso = await createFakeTurso(token);
      await using library = await faultyLibrary(turso);
      const { app } = library;
      const first = await app.client.settings.uploadToTurso({});

      await app.client.projects.create({ name: 'Published unrecorded' });
      await library.failUpload('lost');
      expect(turso.snapshot()?.revision).not.toBe(first.revision);
      expect(await remoteSubjects(turso)).toEqual(['Published unrecorded']);
      expect(await app.client.settings.storageSettings({})).toMatchObject({ lastUpload: first });

      const next = await app.client.settings.uploadToTurso({});

      expect(turso.snapshot()?.revision).toBe(next.revision);
      expect(await app.client.settings.storageSettings({})).toStrictEqual({
        mode: 'turso',
        url,
        lastUpload: next
      });
    });

    test('another device uploading over it still conflicts', async () => {
      const turso = await createFakeTurso(token);
      await using library = await faultyLibrary(turso);
      const { app } = library;
      const first = await app.client.settings.uploadToTurso({});

      await library.failUpload('lost');
      const other = anotherUpload(turso);

      await expect(app.client.settings.uploadToTurso({})).rejects.toMatchObject({
        reason: 'turso.upload_conflict'
      });
      expect(turso.snapshot()?.revision).toBe(other);
      expect(await app.client.settings.storageSettings({})).toMatchObject({ lastUpload: first });
    });

    test.each([false, true])(
      'an upload whose switch never arrived leaves the current one recognised (after a lost reply: %s)',
      async (lostBefore) => {
        const turso = await createFakeTurso(token);
        await using library = await faultyLibrary(turso);
        const { app } = library;

        await app.client.settings.uploadToTurso({});

        if (lostBefore) await library.failUpload('lost');

        const current = turso.snapshot()?.revision;

        await library.failUpload('unsent');
        expect(turso.snapshot()?.revision).toBe(current);

        const next = await app.client.settings.uploadToTurso({});

        expect(turso.snapshot()?.revision).toBe(next.revision);
        expect(await app.client.settings.storageSettings({})).toMatchObject({ lastUpload: next });
      }
    );
  });
});

describe('uploading automatically after the library changes', () => {
  const quietMs = 30_000;
  const chunkWrite = 'INSERT INTO study_snapshot_chunk';
  const pointerSwitch = 'INSERT INTO study_snapshot (id';

  /**
   * A library on a test clock whose requests to the fake database are recorded; `hold` keeps
   * them waiting until released and reports when one arrives. `widest` is the most requests
   * that were ever in flight at once.
   */
  async function syncedLibrary(turso: Pick<FakeTurso, 'handle'>, connect = true) {
    const clock = new TestClock(1_000_000);
    const bodies: string[] = [];
    let gate = Promise.resolve();
    let arrived: (() => void) | undefined;
    let inFlight = 0;
    let widest = 0;
    const app = await createTestApp({
      clock,
      fetch: async (input, init) => {
        bodies.push(String(init?.body));
        widest = Math.max(widest, ++inFlight);

        try {
          arrived?.();
          await gate;

          return await turso.handle(new Request(input, init));
        } finally {
          inFlight -= 1;
        }
      }
    });

    if (connect) await app.client.settings.connectTurso({ url, token });

    return {
      app,
      clock,
      bodies,
      get widest() {
        return widest;
      },
      uploads: () => bodies.filter((body) => body.includes(pointerSwitch)).length,
      hold() {
        const opened = Promise.withResolvers<void>();
        const reached = Promise.withResolvers<void>();

        gate = opened.promise;
        arrived = reached.resolve;

        return { reached: reached.promise, release: opened.resolve };
      },
      [Symbol.asyncDispose]: () => app.close()
    };
  }

  /** Runs `act` with the change stream open, then waits until the sync status satisfies `done`. */
  async function settles(
    app: TestApp,
    act: () => unknown,
    done: (status: TursoSync['status']) => boolean
  ) {
    const controller = new AbortController();
    const status = async () => (await app.client.settings.tursoSync({})).status;

    try {
      const changes = await app.client.system.changes({}, { signal: controller.signal });

      await act();

      if (done(await status())) return status();

      for await (const change of changes)
        if (change !== 'external' && change.includes('settings') && done(await status()))
          return status();

      throw new Error('change stream ended before the upload settled');
    } finally {
      controller.abort();
    }
  }

  const reaches = (app: TestApp, act: () => unknown, status: TursoSync['status']) =>
    settles(app, act, (current) => current === status);

  const create = (app: TestApp, name: string) => app.client.projects.create({ name });

  const remoteSubjects = async (turso: FakeTurso) =>
    (await readDatabaseImage(turso.snapshot()!.image)).projects;

  test('a change uploads once the library has been quiet for the delay, not before', async () => {
    const turso = await createFakeTurso(token);
    await using library = await syncedLibrary(turso);
    const { app, clock } = library;

    await create(app, 'Automatic sentinel');
    clock.adjust(quietMs - 1);
    expect(await app.client.settings.tursoSync({})).toStrictEqual({ status: 'pending' });
    expect(library.uploads()).toBe(0);

    await reaches(app, () => clock.adjust(1), 'idle');
    expect(library.uploads()).toBe(1);
    expect(await remoteSubjects(turso)).toEqual(['Automatic sentinel']);
    expect(await app.client.settings.storageSettings({})).toStrictEqual({
      mode: 'turso',
      url,
      lastUpload: { revision: turso.snapshot()?.revision, uploadedAtMs: 1_000_000 + quietMs }
    });
  });

  test('changes within the delay push it back and upload together once', async () => {
    const turso = await createFakeTurso(token);
    await using library = await syncedLibrary(turso);
    const { app, clock } = library;

    await create(app, 'First');
    clock.adjust(quietMs - 10_000);
    await create(app, 'Second');
    clock.adjust(quietMs - 10_000);
    expect(library.uploads()).toBe(0);

    await reaches(app, () => clock.adjust(10_000), 'idle');
    expect(library.uploads()).toBe(1);
    expect((await remoteSubjects(turso)).toSorted()).toEqual(['First', 'Second']);
  });

  test('recording the upload schedules nothing, while a change made during it uploads next', async () => {
    const turso = await createFakeTurso(token);
    await using library = await syncedLibrary(turso);
    const { app, clock } = library;

    await create(app, 'First');
    const held = library.hold();

    clock.adjust(quietMs);
    await held.reached;
    expect(await app.client.settings.tursoSync({})).toStrictEqual({ status: 'uploading' });
    await create(app, 'During the upload');
    expect(await settles(app, held.release, (status) => status !== 'uploading')).toBe('pending');
    expect(await remoteSubjects(turso)).toEqual(['First']);

    await reaches(app, () => clock.adjust(quietMs), 'idle');
    clock.adjust(quietMs * 10);
    expect(await app.client.settings.tursoSync({})).toStrictEqual({ status: 'idle' });
    expect(library.uploads()).toBe(2);
    expect((await remoteSubjects(turso)).toSorted()).toEqual(['During the upload', 'First']);
  });

  test('an upload from another device pauses automatic uploads until one is confirmed', async () => {
    const { turso, upload } = await uploadedRemote();
    await using library = await syncedLibrary(turso);
    const { app, clock } = library;

    await create(app, 'Replaced sentinel');
    await reaches(app, () => clock.adjust(quietMs), 'conflict');
    expect(library.bodies.filter((body) => body.includes(chunkWrite))).toEqual([]);
    expect(turso.snapshot()?.revision).toBe(upload.revision);

    const sent = library.bodies.length;

    await create(app, 'Later change');
    clock.adjust(quietMs * 10);
    expect(await app.client.settings.tursoSync({})).toStrictEqual({ status: 'conflict' });
    expect(library.bodies).toHaveLength(sent);
    expect(await remoteSubjects(turso)).toEqual(['Uploaded sentinel']);

    const replaced = await app.client.settings.uploadToTurso({ overwrite: true });

    expect(await app.client.settings.tursoSync({})).toStrictEqual({ status: 'idle' });
    expect(turso.snapshot()?.revision).toBe(replaced.revision);

    await create(app, 'After confirming');
    await reaches(app, () => clock.adjust(quietMs), 'idle');
    expect(library.uploads()).toBe(2);
    expect(await remoteSubjects(turso)).toContain('After confirming');
  });

  test('a failed upload waits for the next change instead of retrying', async () => {
    const turso = await createFakeTurso(token);
    await using library = await syncedLibrary(turso);
    const { app, clock } = library;

    await create(app, 'First');
    turso.failFrom(turso.pipelines + 2);
    await reaches(app, () => clock.adjust(quietMs), 'failed');

    const sent = library.bodies.length;

    clock.adjust(quietMs * 10);
    expect(library.bodies).toHaveLength(sent);
    expect(await app.client.settings.tursoSync({})).toStrictEqual({ status: 'failed' });

    turso.failFrom(Infinity);
    await reaches(app, () => create(app, 'Second'), 'pending');
    await reaches(app, () => clock.adjust(quietMs), 'idle');
    expect((await remoteSubjects(turso)).toSorted()).toEqual(['First', 'Second']);
  });

  test('a failed download leaves the waiting upload scheduled', async () => {
    const turso = await createFakeTurso(token);
    await using library = await syncedLibrary(turso);
    const { app, clock } = library;

    await reaches(app, () => create(app, 'Kept waiting'), 'pending');
    await expect(app.client.settings.downloadFromTurso({})).rejects.toMatchObject({
      kind: 'not_found'
    });
    expect(await app.client.settings.tursoSync({})).toStrictEqual({ status: 'pending' });

    await reaches(app, () => clock.adjust(quietMs), 'idle');
    expect(await remoteSubjects(turso)).toContain('Kept waiting');
  });

  test('a library that is not connected never contacts a database', async () => {
    const turso = await createFakeTurso(token);
    await using library = await syncedLibrary(turso, false);
    const { app, clock } = library;

    await create(app, 'Unchosen');
    clock.adjust(quietMs * 10);
    await app.client.settings.saveStorageSettings({ mode: 'local' });
    await create(app, 'Local only');
    clock.adjust(quietMs * 10);

    expect(library.bodies).toEqual([]);
    expect(await app.client.settings.tursoSync({})).toStrictEqual({ status: 'idle' });
  });

  test('a manual upload never runs alongside an automatic one', async () => {
    const turso = await createFakeTurso(token);
    await using library = await syncedLibrary(turso);
    const { app, clock } = library;

    // Pressed while an upload is waiting: the manual upload replaces the scheduled one.
    await create(app, 'First');
    await app.client.settings.uploadToTurso({});
    clock.adjust(quietMs * 10);
    expect(library.uploads()).toBe(1);

    // Pressed while an automatic upload is sending: the manual upload waits for it.
    await create(app, 'Second');
    const held = library.hold();

    clock.adjust(quietMs);
    await held.reached;
    const manual = app.get(TursoSyncService).upload({});

    held.release();
    const { revision } = await manual;

    expect(turso.snapshot()?.revision).toBe(revision);
    expect(library.uploads()).toBe(3);
    expect(library.widest).toBe(1);
    expect(await app.client.settings.tursoSync({})).toStrictEqual({ status: 'idle' });
  });

  /** The stored preference keys of one scope, as written, before any schema reads them. */
  const storedKeys = (app: TestApp, scope: 'storage' | 'private.turso') =>
    app
      .get(DatabaseService)
      .read((tx) =>
        tx.orm.all<{ key: string }>(
          sql`SELECT key FROM preferences WHERE scope = ${scope} ORDER BY key`
        )
      )
      .map((row) => row.key);

  test('stopping sync keeps the library local, forgets the token and cancels a waiting upload', async () => {
    const turso = await createFakeTurso(token);
    await using library = await syncedLibrary(turso);
    const { app, clock } = library;

    await app.client.settings.uploadToTurso({});
    await reaches(app, () => create(app, 'Kept here'), 'pending');
    const sent = library.bodies.length;

    await reaches(app, () => app.client.settings.saveStorageSettings({ mode: 'local' }), 'idle');
    expect(await app.client.settings.storageSettings({})).toStrictEqual({ mode: 'local' });
    expect(storedKeys(app, 'storage')).toEqual(['mode']);
    expect(storedKeys(app, 'private.turso')).toEqual([]);

    clock.adjust(quietMs * 10);
    await create(app, 'Still local');
    clock.adjust(quietMs * 10);
    expect(await app.client.settings.tursoSync({})).toStrictEqual({ status: 'idle' });
    await expect(app.client.settings.uploadToTurso({})).rejects.toMatchObject({ kind: 'config' });
    expect(library.bodies).toHaveLength(sent);
    expect((await subjects(app)).toSorted()).toEqual(['Kept here', 'Still local']);
    expect(await remoteSubjects(turso)).toEqual([]);
  });

  test('stopping sync waits for an upload in flight, which records nothing after it', async () => {
    const turso = await createFakeTurso(token);
    await using library = await syncedLibrary(turso);
    const { app, clock } = library;

    await create(app, 'Sending');
    const held = library.hold();

    clock.adjust(quietMs);
    await held.reached;
    const stopped = app.client.settings.saveStorageSettings({ mode: 'local' });

    expect(await app.client.settings.storageSettings({})).toMatchObject({ mode: 'turso' });
    held.release();
    await stopped;

    expect(await remoteSubjects(turso)).toEqual(['Sending']);
    expect(storedKeys(app, 'storage')).toEqual(['mode']);
    expect(storedKeys(app, 'private.turso')).toEqual([]);
    expect(await app.client.settings.tursoSync({})).toStrictEqual({ status: 'idle' });
  });

  test('reconnecting keeps the last upload for the same database and drops it for another', async () => {
    const turso = await createFakeTurso(token);
    await using library = await syncedLibrary(turso);
    const { app } = library;
    const upload = await app.client.settings.uploadToTurso({});

    await app.client.settings.connectTurso({ url: 'libsql://study-org.turso.io', token });
    expect(await app.client.settings.storageSettings({})).toStrictEqual({
      mode: 'turso',
      url,
      lastUpload: upload
    });

    const other = 'https://other-org.turso.io';

    await expect(
      app.client.settings.connectTurso({ url: other, token: 'rejected' })
    ).rejects.toMatchObject({ kind: 'auth' });
    expect(await app.client.settings.storageSettings({})).toStrictEqual({
      mode: 'turso',
      url,
      lastUpload: upload
    });
    expect(storedKeys(app, 'private.turso')).toEqual(['token']);

    await app.client.settings.connectTurso({ url: other, token });
    expect(await app.client.settings.storageSettings({})).toStrictEqual({
      mode: 'turso',
      url: other
    });
  });

  test('reconnecting retries a failed upload but keeps a conflict paused', async () => {
    const turso = await createFakeTurso(token);
    await using library = await syncedLibrary(turso);
    const { app, clock } = library;

    await create(app, 'First');
    turso.failFrom(turso.pipelines + 2);
    await reaches(app, () => clock.adjust(quietMs), 'failed');
    turso.failFrom(Infinity);
    await app.client.settings.connectTurso({ url, token });
    expect(await app.client.settings.tursoSync({})).toStrictEqual({ status: 'pending' });
    await reaches(app, () => clock.adjust(quietMs), 'idle');
    expect(await remoteSubjects(turso)).toEqual(['First']);

    const { turso: shared, upload } = await uploadedRemote();
    await using second = await syncedLibrary(shared);

    await create(second.app, 'Replaced sentinel');
    await reaches(second.app, () => second.clock.adjust(quietMs), 'conflict');
    await second.app.client.settings.connectTurso({ url, token });
    second.clock.adjust(quietMs * 10);
    expect(await second.app.client.settings.tursoSync({})).toStrictEqual({ status: 'conflict' });
    expect(second.uploads()).toBe(0);
    expect(shared.snapshot()?.revision).toBe(upload.revision);
  });

  /** Two databases behind one library: requests reach the one their origin names. */
  const routed = (shared: FakeTurso, other: FakeTurso, otherUrl: string) => ({
    handle: (request: Request) =>
      (new URL(request.url).origin === otherUrl ? other : shared).handle(request)
  });

  test('connecting another database lifts a conflict and uploads to it after the delay', async () => {
    const { turso: shared, upload } = await uploadedRemote();
    const other = await createFakeTurso(token);
    const otherUrl = 'https://other-org.turso.io';
    await using library = await syncedLibrary(routed(shared, other, otherUrl));
    const { app, clock } = library;

    await create(app, 'Replaced sentinel');
    await reaches(app, () => clock.adjust(quietMs), 'conflict');

    await app.client.settings.connectTurso({ url: otherUrl, token });
    expect(await app.client.settings.tursoSync({})).toStrictEqual({ status: 'pending' });
    await reaches(app, () => clock.adjust(quietMs), 'idle');
    expect(await remoteSubjects(other)).toEqual(['Replaced sentinel']);
    expect(shared.snapshot()?.revision).toBe(upload.revision);
  });

  test('a connection without a token fails once, sends nothing and asks for a token', async () => {
    const turso = await createFakeTurso(token);
    await using library = await syncedLibrary(turso);
    const { app, clock } = library;

    // An imported export of a connected library keeps the URL but never the token.
    app
      .get(DatabaseService)
      .transaction([], (tx) =>
        tx.orm.run(sql`DELETE FROM preferences WHERE scope = 'private.turso'`)
      );
    const sent = library.bodies.length;

    await create(app, 'Unsent');
    expect(await app.client.settings.tursoSync({})).toStrictEqual({
      status: 'pending',
      tokenMissing: true
    });
    await reaches(app, () => clock.adjust(quietMs), 'failed');
    clock.adjust(quietMs * 10);
    expect(await app.client.settings.tursoSync({})).toStrictEqual({
      status: 'failed',
      tokenMissing: true
    });
    await expect(app.client.settings.uploadToTurso({})).rejects.toMatchObject({ kind: 'config' });
    expect(library.bodies).toHaveLength(sent);

    await app.client.settings.connectTurso({ url, token });
    expect(await app.client.settings.tursoSync({})).toStrictEqual({ status: 'pending' });
    await reaches(app, () => clock.adjust(quietMs), 'idle');
    expect(await remoteSubjects(turso)).toEqual(['Unsent']);
  });
});
