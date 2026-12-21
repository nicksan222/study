import { Injectable, Module } from '@nestjs/common';
import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { sql } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database';
import { withSnapshot } from '#core/database/bun';
import type { Fetch } from '#core/http';

import { temporaryTestDirectory } from '../../test/testing/support/resources.ts';
import { dropbox } from './strategies/dropbox.stub.ts';
import { SyncProvider, SyncProviderStrategy } from './strategies/sync-provider.strategy.ts';
import { MemoryRemoteStore } from './support/memory-remote-store.ts';
import type { RemoteStore } from './support/remote-store.ts';

/** Every application in a test syncs with this one remote, as two devices would. */
let shared = new MemoryRemoteStore();

/** The loopback port the fake provider's registration fixes; any free port when unset. */
let loopbackPort: number | undefined;

/** A provider the sync feature has never heard of, registered only by its decorator. */
@SyncProviderStrategy()
@Injectable()
class FakeSyncProvider extends SyncProvider {
  readonly id = 'fake';

  get oauth() {
    return {
      authorizeUrl: 'https://fake.test/authorize',
      tokenUrl: 'https://fake.test/token',
      scopes: ['files'],
      loopbackPort
    };
  }

  async account(request: Fetch): Promise<string> {
    const response = await request('https://fake.test/me');

    return response.text();
  }

  remote(): RemoteStore {
    return shared;
  }
}

@Module({ providers: [FakeSyncProvider] })
class FakeSyncModule {}

/** The fake provider's token and account endpoints; every other request answers empty JSON. */
const fakeService: Fetch = async (input, init) => {
  const url = String(input);

  if (url === 'https://fake.test/token')
    return Response.json({ access_token: 'access', refresh_token: 'refresh', expires_in: 3600 });

  if (url === 'https://fake.test/me')
    return new Response(
      new Headers(init?.headers).get('Authorization') === 'Bearer access'
        ? 'reader@example.com'
        : 'anonymous'
    );

  return Response.json({});
};

function syncApp(): Promise<TestApp> {
  return createTestApp({
    modelUpdateNotices: false,
    syncClients: { fake: 'fake-client' },
    fetch: fakeService,
    imports: [FakeSyncModule]
  });
}

/** Signs in through the loopback callback, as the browser redirect would. */
async function connect(app: TestApp) {
  const attempt = await app.client.sync.beginConnect({ provider: 'fake' });
  const authorize = new URL(attempt.url);
  const callback = new URL(authorize.searchParams.get('redirect_uri')!);

  expect(authorize.origin + authorize.pathname).toBe('https://fake.test/authorize');
  expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
  expect(authorize.searchParams.get('client_id')).toBe('fake-client');
  callback.search = new URLSearchParams({
    state: authorize.searchParams.get('state')!,
    code: 'granted'
  }).toString();
  expect((await fetch(callback)).status).toBe(200);

  return app.client.sync.completeConnect({ attemptId: attempt.attemptId });
}

test('lists every discovered provider and whether this build can connect it', async () => {
  shared = new MemoryRemoteStore();
  await using app = await syncApp();

  expect(await app.client.sync.status({})).toStrictEqual({
    restartRequired: false,
    providers: [
      {
        id: 'dropbox',
        configured: false,
        connected: false,
        account: null,
        lastSyncedAt: null,
        conflict: false
      },
      {
        id: 'fake',
        configured: true,
        connected: false,
        account: null,
        lastSyncedAt: null,
        conflict: false
      }
    ]
  });
  await expect(app.client.sync.beginConnect({ provider: 'dropbox' })).rejects.toMatchObject({
    kind: 'config'
  });
  await expect(app.client.sync.beginConnect({ provider: 'unknown' })).rejects.toMatchObject({
    kind: 'invalid_input'
  });
  await expect(app.client.sync.syncNow({ provider: 'fake' })).rejects.toMatchObject({
    kind: 'invalid_input'
  });
});

/** The library image `head` names, reassembled from its chunks as another device would. */
async function remoteImage(store: MemoryRemoteStore): Promise<Uint8Array> {
  const text = async (name: string) => new TextDecoder().decode((await store.get(name))!.bytes);
  const manifest: { chunks: string[] } = JSON.parse(await text(`manifests/${await text('head')}`));
  const chunks = await Promise.all(
    manifest.chunks.map(async (hash) => (await store.get(`chunks/${hash}`))!.bytes)
  );
  const image = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));

  for (const [index, chunk] of chunks.entries()) image.set(chunk, index * chunks[0]!.length);

  return image;
}

test('the pushed library carries no credentials and the device keeps its own', async () => {
  shared = new MemoryRemoteStore();
  await using app = await syncApp();
  const refreshToken = `refresh-${crypto.randomUUID()}`;
  const apiKey = `key-${crypto.randomUUID()}`;

  await connect(app);
  await app
    .get(DatabaseService)
    .transaction([], (tx) =>
      tx.run(
        sql`INSERT INTO preferences(scope, key, value) VALUES ('private.chatgpt', 'account', ${JSON.stringify(
          { subject: 'reader', clientId: 'client', refreshToken, sharing: false }
        )})`
      )
    );
  await app.client.auth.saveApiKey({ provider: 'groq', apiKey });
  await app.client.projects.create({ name: 'Synced project' });

  expect(await app.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({ outcome: 'pushed' });
  expect(await app.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({
    outcome: 'nothing'
  });

  const image = await remoteImage(shared);
  const text = new TextDecoder('latin1').decode(image);

  expect({ refreshToken: text.includes(refreshToken), apiKey: text.includes(apiKey) }).toEqual({
    refreshToken: false,
    apiKey: false
  });

  await using directory = await temporaryTestDirectory();
  const path = `${directory.path}/remote.sqlite`;

  await Bun.write(path, image);

  await withSnapshot(path, (snapshot) => {
    expect(snapshot.orm.get(sql`PRAGMA integrity_check`)).toEqual({ integrity_check: 'ok' });
    expect(snapshot.orm.all(sql`SELECT name FROM projects`)).toEqual([{ name: 'Synced project' }]);
    expect(
      snapshot.orm.get(sql`SELECT count(*) AS n FROM preferences WHERE scope LIKE 'private.%'`)
    ).toEqual({ n: 0n });
  });

  expect(await app.client.auth.providers({})).toContainEqual(
    expect.objectContaining({ id: 'groq', configured: true })
  );
});

test('redirects to the loopback port the provider registered, and names a taken one', async () => {
  shared = new MemoryRemoteStore();
  await using app = await syncApp();
  // Any local server holds the port; the Dropbox stub is one already declared.
  const holder = dropbox.start();
  const port = Number(holder.url.port);

  loopbackPort = port;

  try {
    await expect(app.client.sync.beginConnect({ provider: 'fake' })).rejects.toMatchObject({
      kind: 'transient',
      reason: 'signin.port_busy'
    });
    await holder[Symbol.asyncDispose]();
    const attempt = await app.client.sync.beginConnect({ provider: 'fake' });

    await app.client.sync.cancelConnect({ attemptId: attempt.attemptId });
    expect(new URL(attempt.url).searchParams.get('redirect_uri')).toBe(
      `http://127.0.0.1:${port}/auth/callback`
    );
  } finally {
    loopbackPort = undefined;
    await holder[Symbol.asyncDispose]();
  }
});

test('a disconnected account leaves no tokens behind and reconnects where it left off', async () => {
  shared = new MemoryRemoteStore();
  await using app = await syncApp();
  const tokens = `${app.databasePath}.sync/fake.json`;
  const fake = async () =>
    (await app.client.sync.status({})).providers.find(({ id }) => id === 'fake');

  await connect(app);
  expect(await app.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({ outcome: 'pushed' });
  expect(await Bun.file(tokens).text()).toContain('refresh');

  // A connection started and cancelled while connected leaves the account as it was.
  const attempt = await app.client.sync.beginConnect({ provider: 'fake' });

  expect(await app.client.sync.cancelConnect({ attemptId: attempt.attemptId })).toBe(true);
  expect(await fake()).toMatchObject({ connected: true, account: 'reader@example.com' });

  await app.client.sync.disconnect({ provider: 'fake' });
  expect(await Bun.file(tokens).exists()).toBe(false);
  await expect(app.client.sync.syncNow({ provider: 'fake' })).rejects.toMatchObject({
    reason: 'sync.not_connected'
  });

  // Reconnected, the remote already holds this library, so there is nothing to move.
  await connect(app);
  expect(await app.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({ outcome: 'nothing' });
  expect(await fake()).toMatchObject({ connected: true, conflict: false });
});

test('a cancelled connection cannot be completed', async () => {
  shared = new MemoryRemoteStore();
  await using app = await syncApp();
  const attempt = await app.client.sync.beginConnect({ provider: 'fake' });

  expect(await app.client.sync.cancelConnect({ attemptId: attempt.attemptId })).toBe(true);
  await expect(
    app.client.sync.completeConnect({ attemptId: attempt.attemptId })
  ).rejects.toMatchObject({ kind: 'invalid_input' });
  expect(await app.client.sync.cancelConnect({})).toBe(false);
});

test('connects a provider, pushes the library and records a conflict from another device', async () => {
  shared = new MemoryRemoteStore();
  await using first = await syncApp();
  const connected = await connect(first);

  expect(connected.providers.find(({ id }) => id === 'fake')).toMatchObject({
    connected: true,
    account: 'reader@example.com',
    lastSyncedAt: null
  });
  expect(await first.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({
    outcome: 'pushed'
  });
  expect(await first.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({
    outcome: 'nothing'
  });
  const head = await shared.get('head');

  await using second = await syncApp();

  await connect(second);
  await second.client.projects.create({ name: 'Only on the second device' });
  expect(await second.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({
    outcome: 'conflict'
  });
  expect(await shared.get('head')).toStrictEqual(head);
  expect(
    (await second.client.sync.status({})).providers.find(({ id }) => id === 'fake')
  ).toMatchObject({ connected: true, conflict: true });

  await using reopened = await first.reopen();

  expect(
    (await reopened.client.sync.status({})).providers.find(({ id }) => id === 'fake')
  ).toMatchObject({ connected: true, account: 'reader@example.com', conflict: false });
  expect(await reopened.client.sync.disconnect({ provider: 'fake' })).toMatchObject({
    providers: expect.arrayContaining([
      expect.objectContaining({ id: 'fake', connected: false, account: null })
    ])
  });
});
