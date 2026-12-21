import { Injectable, Module } from '@nestjs/common';
import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { expect, test } from 'vite-plus/test';

import type { Fetch } from '#core/http';

import { SyncProvider, SyncProviderStrategy } from './strategies/sync-provider.strategy.ts';
import { MemoryRemoteStore } from './support/memory-remote-store.ts';
import type { RemoteStore } from './support/remote-store.ts';

/** Every application in a test syncs with this one remote, as two devices would. */
let shared = new MemoryRemoteStore();

/** A provider the sync feature has never heard of, registered only by its decorator. */
@SyncProviderStrategy()
@Injectable()
class FakeSyncProvider extends SyncProvider {
  readonly id = 'fake';

  readonly oauth = {
    authorizeUrl: 'https://fake.test/authorize',
    tokenUrl: 'https://fake.test/token',
    scopes: ['files']
  };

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
