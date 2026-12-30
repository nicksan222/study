import { Injectable, Module } from '@nestjs/common';
import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { sql } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { STUDY_ENVIRONMENT } from '#core/config';
import { DatabaseService } from '#core/database';
import { withSnapshot } from '#core/database/bun';
import type { Fetch } from '#core/http';
import { settleShortVideos } from '#test/shorts';

import { temporaryTestDirectory } from '../../test/testing/support/resources.ts';
import { providerFailed } from './errors.ts';
import { dropbox } from './strategies/dropbox.stub.ts';
import { SyncProvider, SyncProviderStrategy } from './strategies/sync-provider.strategy.ts';
import { MemoryRemoteStore } from './support/memory-remote-store.ts';
import { RemoteStore } from './support/remote-store.ts';

/** Every application in a test syncs with this one remote, as two devices would. */
let shared = new MemoryRemoteStore();

/** The store the fake provider hands out for an account's requests; the shared one by default. */
let remoteFor: (request: Fetch) => RemoteStore = () => shared;

/** Whether the fake provider has revoked every grant it issued. */
let revoked = false;

/** The loopback port the fake provider's registration fixes; any free port when unset. */
let loopbackPort: number | undefined;

/** A provider the sync feature has never heard of, registered only by its decorator. */
@SyncProviderStrategy()
@Injectable()
class FakeSyncProvider extends SyncProvider {
  readonly id = 'fake';
  readonly name = 'Fake Drive';
  // The tests supply the client id through `syncClients`; any catalogued variable will do here.
  readonly clientIdVariable = 'STUDY_DROPBOX_APP_KEY';
  readonly clientSecretVariable = 'STUDY_GOOGLE_CLIENT_SECRET';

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

  remote(request: Fetch): RemoteStore {
    return remoteFor(request);
  }
}

/** The shared remote, with `before` run ahead of each read and `after` behind each write. */
class ObservedStore extends RemoteStore {
  constructor(
    private readonly before: () => Promise<void>,
    private readonly after: (name: string) => void = () => undefined
  ) {
    super();
  }

  async get(name: string) {
    await this.before();

    return shared.get(name);
  }

  list(prefix: string) {
    return shared.list(prefix);
  }

  async put(name: string, bytes: Uint8Array, ifVersion?: string) {
    const version = await shared.put(name, bytes, ifVersion);

    this.after(name);

    return version;
  }
}

@Module({ providers: [FakeSyncProvider] })
class FakeSyncModule {}

/** The form bodies the fake provider's token endpoint received. */
let tokenRequests: URLSearchParams[] = [];

/** The fake provider's token and account endpoints; every other request answers empty JSON. */
const fakeService: Fetch = async (input, init) => {
  const url = String(input);

  if (url === 'https://fake.test/token') {
    tokenRequests.push(new URLSearchParams(String(init?.body)));

    return revoked
      ? Response.json({ error: 'invalid_grant' }, { status: 400 })
      : Response.json({ access_token: 'access', refresh_token: 'refresh', expires_in: 3600 });
  }

  if (url === 'https://fake.test/files' && revoked) return new Response(null, { status: 401 });

  if (url === 'https://fake.test/me')
    return new Response(
      new Headers(init?.headers).get('Authorization') === 'Bearer access'
        ? 'reader@example.com'
        : 'anonymous'
    );

  return Response.json({});
};

/**
 * A device on the shared remote; `environment` stands in for the process environment and
 * `syncClientSecrets` supplies the fake provider's secret unless a test withholds it.
 */
function syncApp(
  environment: Record<string, string> = {},
  syncClientSecrets: Record<string, string> = { fake: 'fake-secret' }
): Promise<TestApp> {
  return createTestApp({
    modelUpdateNotices: false,
    syncClients: { fake: 'fake-client' },
    syncClientSecrets,
    fetch: fakeService,
    imports: [FakeSyncModule],
    configure: (builder) => builder.overrideProvider(STUDY_ENVIRONMENT).useValue(environment)
  });
}

/** Starts every test on an empty remote that the fake provider serves as is. */
function freshRemote(): void {
  shared = new MemoryRemoteStore();
  remoteFor = () => shared;
  revoked = false;
  tokenRequests = [];
}

async function fakeStatus(app: TestApp) {
  return (await app.client.sync.status({})).providers.find(({ id }) => id === 'fake');
}

async function projectNames(app: TestApp): Promise<string[]> {
  return (await app.client.projects.list({ limit: 100 })).items.map(({ name }) => name).sort();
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

test('lists every discovered provider by name and whether this build can connect it', async () => {
  freshRemote();
  await using app = await syncApp();
  const unconnected = {
    configured: false,
    connected: false,
    account: null,
    lastSyncedAt: null,
    conflict: false,
    reconnectRequired: false
  };

  expect(await app.client.sync.status({})).toStrictEqual({
    restartRequired: false,
    capabilities: { connect: true, apply: true },
    providers: [
      { ...unconnected, id: 'dropbox', name: 'Dropbox' },
      { ...unconnected, id: 'fake', name: 'Fake Drive', configured: true },
      { ...unconnected, id: 'google-drive', name: 'Google Drive' },
      { ...unconnected, id: 'onedrive', name: 'OneDrive' }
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

test('a provider takes its client id from the catalogued variable it declares', async () => {
  freshRemote();
  await using app = await syncApp({ STUDY_DROPBOX_APP_KEY: 'app-key' });
  const attempt = await app.client.sync.beginConnect({ provider: 'dropbox' });

  await app.client.sync.cancelConnect({ attemptId: attempt.attemptId });
  expect(new URL(attempt.url).searchParams.get('client_id')).toBe('app-key');
  expect((await app.client.sync.status({})).providers).toContainEqual(
    expect.objectContaining({ id: 'dropbox', configured: true })
  );
});

test('a provider that declares a client secret is configured only once the secret is set', async () => {
  freshRemote();
  await using withoutSecret = await syncApp({}, {});

  expect(await fakeStatus(withoutSecret)).toMatchObject({ configured: false });
  await expect(withoutSecret.client.sync.beginConnect({ provider: 'fake' })).rejects.toMatchObject({
    kind: 'config'
  });

  await using fromEnvironment = await syncApp(
    { STUDY_GOOGLE_CLIENT_SECRET: 'installed-secret' },
    {}
  );

  expect(await fakeStatus(fromEnvironment)).toMatchObject({ configured: true });
  await connect(fromEnvironment);

  await using fromOptions = await syncApp();

  await connect(fromOptions);
  expect(tokenRequests.map((body) => body.get('client_secret'))).toStrictEqual([
    'installed-secret',
    'fake-secret'
  ]);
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
  freshRemote();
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
  freshRemote();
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
  freshRemote();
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
  freshRemote();
  await using app = await syncApp();
  const attempt = await app.client.sync.beginConnect({ provider: 'fake' });

  expect(await app.client.sync.cancelConnect({ attemptId: attempt.attemptId })).toBe(true);
  await expect(
    app.client.sync.completeConnect({ attemptId: attempt.attemptId })
  ).rejects.toMatchObject({ kind: 'invalid_input' });
  expect(await app.client.sync.cancelConnect({})).toBe(false);
});

test('a second device settles a conflict by taking the cloud copy at its next start', async () => {
  freshRemote();
  await using first = await syncApp();
  const connected = await connect(first);

  expect(connected.providers.find(({ id }) => id === 'fake')).toMatchObject({
    connected: true,
    account: 'reader@example.com',
    lastSyncedAt: null
  });
  await first.client.projects.create({ name: 'From the first device' });
  expect(await first.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({
    outcome: 'pushed'
  });
  const head = await shared.get('head');

  await using second = await syncApp();

  await connect(second);
  await second.client.projects.create({ name: 'Only on the second device' });
  expect(await second.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({
    outcome: 'conflict'
  });
  expect(await shared.get('head')).toStrictEqual(head);
  expect(await fakeStatus(second)).toMatchObject({ conflict: true, lastSyncedAt: null });

  expect(await second.client.sync.syncNow({ provider: 'fake', resolve: 'pull' })).toStrictEqual({
    outcome: 'pulled'
  });
  expect(await second.client.sync.status({})).toMatchObject({ restartRequired: true });
  expect(await shared.get('head')).toStrictEqual(head);

  await using restarted = await second.reopen();

  expect(await projectNames(restarted)).toEqual(['From the first device']);
  expect(await restarted.client.sync.status({})).toMatchObject({ restartRequired: false });
  expect(await fakeStatus(restarted)).toMatchObject({
    connected: true,
    conflict: false,
    lastSyncedAt: expect.any(Number)
  });
  expect(await restarted.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({
    outcome: 'nothing'
  });
});

test('a conflict settled by keeping this library replaces the cloud copy', async () => {
  freshRemote();
  await using first = await syncApp();

  await connect(first);
  await first.client.projects.create({ name: 'From the first device' });
  await first.client.sync.syncNow({ provider: 'fake' });

  await using second = await syncApp();

  await connect(second);
  await second.client.projects.create({ name: 'Kept on the second device' });
  expect(await second.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({
    outcome: 'conflict'
  });
  expect(await second.client.sync.syncNow({ provider: 'fake', resolve: 'push' })).toStrictEqual({
    outcome: 'pushed'
  });
  expect(await fakeStatus(second)).toMatchObject({ conflict: false });

  // The first device changed nothing since it pushed, so it takes the replaced copy.
  expect(await first.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({
    outcome: 'pulled'
  });
  await using restarted = await first.reopen();

  expect(await projectNames(restarted)).toEqual(['Kept on the second device']);
});

/** Two devices that agree on one cloud copy, each having applied or pushed it. */
async function agreedDevices() {
  const first = await syncApp();

  await connect(first);
  await first.client.projects.create({ name: 'Agreed' });
  await first.client.sync.syncNow({ provider: 'fake' });

  const fresh = await syncApp();

  await connect(fresh);
  await fresh.client.projects.create({ name: 'Replaced' });
  await fresh.client.sync.syncNow({ provider: 'fake' });
  await fresh.client.sync.syncNow({ provider: 'fake', resolve: 'pull' });

  const second = await fresh.reopen();

  // A forced pull keeps the replaced library until it is discarded deliberately.
  await second.client.system.discardRestoreRecovery({});

  return { first, second };
}

test('a pulled copy that was never applied is not taken as agreed', async () => {
  freshRemote();
  const devices = await agreedDevices();
  await using first = devices.first;
  await using second = devices.second;

  await first.client.projects.create({ name: 'Newer on the first device' });
  expect(await first.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({
    outcome: 'pushed'
  });
  const head = await shared.get('head');

  expect(await second.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({
    outcome: 'pulled'
  });
  // Written after the pull, this change makes the staged copy stale, so the start drops it.
  await second.client.projects.create({ name: 'Written after the pull' });
  await using restarted = await second.reopen();

  expect(await projectNames(restarted)).toEqual(['Agreed', 'Written after the pull']);
  expect(await restarted.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({
    outcome: 'conflict'
  });
  expect(await shared.get('head')).toStrictEqual(head);
});

test('a push whose answer was lost is agreed once the head names it', async () => {
  freshRemote();
  await using app = await syncApp();
  let lose = true;

  await connect(app);
  await app.client.sync.syncNow({ provider: 'fake' });
  await app.client.projects.create({ name: 'Pushed without an answer' });
  // The provider moves the head and the answer never arrives.
  remoteFor = () =>
    new ObservedStore(
      async () => undefined,
      (name) => {
        if (name !== 'head' || !lose) return;

        lose = false;

        throw providerFailed(503);
      }
    );

  await expect(app.client.sync.syncNow({ provider: 'fake' })).rejects.toMatchObject({
    kind: 'transient'
  });
  await app.client.projects.create({ name: 'Written afterwards' });

  expect(await app.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({ outcome: 'pushed' });
  expect(await fakeStatus(app)).toMatchObject({ conflict: false });
});

/** The shared remote, recording each agreed version the engine places a head against. */
class RelatingStore extends ObservedStore {
  constructor(private readonly placed: string[]) {
    super(async () => undefined);
  }

  override relation(earlier: string): 'follows' {
    this.placed.push(earlier);

    return 'follows';
  }
}

async function headVersion(): Promise<string | undefined> {
  return (await shared.get('head'))?.version;
}

test('the head version a sync agreed on is the one the next sync starts from', async () => {
  freshRemote();
  const placed: string[] = [];

  remoteFor = () => new RelatingStore(placed);
  await using first = await syncApp();

  await connect(first);
  await first.client.projects.create({ name: 'From the first device' });
  expect(await first.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({
    outcome: 'pushed'
  });
  const pushed = await headVersion();

  // Saved across a restart.
  await using reopened = await first.reopen();

  await reopened.client.projects.create({ name: 'Changed on the first device' });

  await using second = await syncApp();

  await connect(second);
  await second.client.projects.create({ name: 'From the second device' });
  await second.client.sync.syncNow({ provider: 'fake', resolve: 'push' });
  const replaced = await headVersion();

  // Kept through a conflict.
  for (const _ of [1, 2])
    expect(await reopened.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({
      outcome: 'conflict'
    });

  expect(await reopened.client.sync.syncNow({ provider: 'fake', resolve: 'pull' })).toStrictEqual({
    outcome: 'pulled'
  });
  expect(placed).toStrictEqual([pushed, pushed, pushed]);

  // The pulled copy's version is agreed once the restart applies it.
  placed.length = 0;
  await using restarted = await reopened.reopen();

  expect(await restarted.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({
    outcome: 'nothing'
  });
  expect(placed).toStrictEqual([replaced]);
});

test('a revoked grant asks for the account to be connected again', async () => {
  freshRemote();
  await using app = await syncApp();

  await connect(app);
  remoteFor = (request) =>
    new ObservedStore(async () => {
      const response = await request('https://fake.test/files');

      await response.body?.cancel();
    });
  revoked = true;

  await expect(app.client.sync.syncNow({ provider: 'fake' })).rejects.toMatchObject({
    reason: 'sync.reconnect_required'
  });
  expect(await fakeStatus(app)).toMatchObject({ connected: true, reconnectRequired: true });

  revoked = false;
  await connect(app);
  expect(await fakeStatus(app)).toMatchObject({ connected: true, reconnectRequired: false });
  expect(await app.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({ outcome: 'pushed' });
});

test('shorts stay on their device, so making one leaves nothing to sync', async () => {
  freshRemote();
  await using app = await syncApp();

  await connect(app);
  await app.client.projects.create({ name: 'Mountains' });
  expect(await app.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({ outcome: 'pushed' });

  await app.client.shorts.compose({
    title: 'Glaciers carve valleys',
    style: 'bold',
    scenes: [{ scene: 'takeaway', say: 'Ice moves.', takeaway: 'Slow and strong' }]
  });
  await settleShortVideos(app);

  expect(await app.client.sync.syncNow({ provider: 'fake' })).toStrictEqual({ outcome: 'nothing' });
});
