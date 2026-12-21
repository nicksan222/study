import { Global, Module } from '@nestjs/common';
import type { ModuleMetadata } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { BackupParticipant, BackupParticipants } from '#core/backups';
import { BunBackupsModule, FileBackupsService } from '#core/backups/bun';
import { Clock } from '#core/clock';
import { studyConfig } from '#core/config';
import type { Transaction } from '#core/database';
import { DatabaseModule, DatabaseService } from '#core/database';
import { Db } from '#core/database/bun';
import { WebDatabaseModule } from '#core/database/web';
import { MAX_BACKUP_BYTES } from '#system/api';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { temporaryTestDirectory } from '../../test/testing/support/resources.ts';
import { BunSyncModule } from './bun/index.ts';
import { decide, encodeManifest, remoteChunk, sha256 } from './support/manifest.ts';
import type { SyncAction } from './support/manifest.ts';
import { MemoryRemoteStore } from './support/memory-remote-store.ts';
import type { RemoteStore, VersionRelation } from './support/remote-store.ts';
import { SyncEngine } from './sync-engine.service.ts';
import type { Agreed, RemoteObject, SyncOptions } from './sync.types.ts';
import { WebSyncModule } from './web/index.ts';

/**
 * Counts chunk transfers and can hold a head swap until a test releases it. `relationTo` is how
 * it places every head against the agreed version: a lagging read is `'behind'`, and a head on
 * a line of writes the agreed version is not on is `'diverged'`.
 */
class CountingStore extends MemoryRemoteStore {
  uploaded = 0;
  downloaded = 0;
  relationTo: VersionRelation = 'follows';
  /** A head a lagging read still answers. */
  staleHead?: RemoteObject;
  beforeHead?: () => Promise<void>;

  override relation(): VersionRelation {
    return this.relationTo;
  }

  override async put(name: string, bytes: Uint8Array, ifVersion?: string): Promise<string> {
    if (name.startsWith('chunks/')) this.uploaded++;

    if (name === 'head') await this.beforeHead?.();

    return super.put(name, bytes, ifVersion);
  }

  override async get(name: string) {
    if (name.startsWith('chunks/')) this.downloaded++;

    if (name === 'head' && this.staleHead) return this.staleHead;

    return super.get(name);
  }

  reset() {
    this.uploaded = 0;
    this.downloaded = 0;
  }

  async manifest(): Promise<{ pageCount: number; chunks: string[] }> {
    const head = new TextDecoder().decode((await super.get('head'))?.bytes);

    return JSON.parse(new TextDecoder().decode((await super.get(`manifests/${head}`))?.bytes));
  }
}

/** A participant that keeps one preference scope on the device, as sign-in does its credentials. */
@BackupParticipant()
class DeviceSecrets {
  static readonly scope = 'private.sync-test';

  async sanitizeBackup(tx: Transaction): Promise<void> {
    await tx.run(sql`DELETE FROM preferences WHERE scope = ${DeviceSecrets.scope}`);
  }
}

@Global()
@Module({ imports: [DatabaseModule], providers: [Clock], exports: [Clock, DatabaseModule] })
class WebDatabaseTestingModule {}

/** The engine bound to the devices' shared remote. */
interface DeviceSync {
  sync(last: string | undefined, pending?: string): ReturnType<SyncEngine['sync']>;
  /** Syncs from a full agreed baseline. */
  from(agreed: Agreed, options?: SyncOptions): ReturnType<SyncEngine['sync']>;
  /** Replaces the remote copy with this library. */
  push(): Promise<string>;
  /** Stages the remote copy to replace this library at the next start. */
  pull(): Promise<string>;
}

interface Device {
  readonly sync: DeviceSync;
  readonly db: DatabaseService;
  readonly path: string;
  /** Closes and reopens the library, which activates a pulled copy on Bun. */
  restart(): Promise<Device>;
  /** Drops the copy of the library a pulled copy replaced, as Data settings does. */
  discardRecovery(): Promise<void>;
}

const modules = new Set<TestingModule>();

const directories: Awaited<ReturnType<typeof temporaryTestDirectory>>[] = [];

afterEach(async () => {
  try {
    await Promise.all([...modules].map((module) => module.close()));
    modules.clear();
  } finally {
    await Promise.all(directories.splice(0).map((directory) => directory[Symbol.asyncDispose]()));
  }
});

async function start(imports: NonNullable<ModuleMetadata['imports']>) {
  const module = await Test.createTestingModule({
    imports: [DiscoveryModule, ...imports],
    providers: [SyncEngine, BackupParticipants, DeviceSecrets]
  }).compile();

  modules.add(module);
  await module.init();

  return module;
}

function bound(module: TestingModule, remote: RemoteStore): DeviceSync {
  const engine = module.get(SyncEngine);

  return {
    sync: (last, pending) => engine.sync(remote, { last, pending }),
    from: (agreed, options) => engine.sync(remote, agreed, options),
    push: async () => (await engine.sync(remote, {}, { resolve: 'push' })).manifest,
    pull: async () => (await engine.sync(remote, {}, { resolve: 'pull' })).manifest
  };
}

const hosts = {
  async bun(remote: RemoteStore, path: string): Promise<Device> {
    const module = await start([
      DatabaseTestingModule.forRoot(path),
      BunBackupsModule,
      BunSyncModule
    ]);

    return {
      sync: bound(module, remote),
      db: module.get(DatabaseService),
      path,
      restart: async () => {
        await module.close();
        modules.delete(module);

        return hosts.bun(remote, path);
      },
      discardRecovery: () => module.get(FileBackupsService).discardRecovery()
    };
  },
  async web(remote: RemoteStore, path: string): Promise<Device> {
    const module = await start([
      studyConfig({ databasePath: ':memory:' }),
      WebDatabaseModule,
      { module: WebDatabaseTestingModule },
      WebSyncModule
    ]);
    const device: Device = {
      sync: bound(module, remote),
      db: module.get(DatabaseService),
      path,
      restart: async () => device,
      discardRecovery: async () => {}
    };

    return device;
  }
};

type Host = keyof typeof hosts;

/** Devices on `kinds` of host that share one remote, each with its own library. */
async function devices(...kinds: Host[]) {
  const directory = await temporaryTestDirectory();

  directories.push(directory);

  const remote = new CountingStore();
  const opened: Device[] = [];

  for (const [index, host] of kinds.entries())
    opened.push(await hosts[host](remote, `${directory.path}/${index}.sqlite`));

  return { remote, opened };
}

/** Adds projects with incompressible names, a little over 2 MiB per 10,000 with their index. */
function addProjects(db: DatabaseService, count: number) {
  return db.transaction(['projects'], (tx) =>
    tx.run(sql`
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
      INSERT INTO projects(name, created_at, updated_at) SELECT hex(randomblob(48)), i, i FROM n`)
  );
}

function projects(db: DatabaseService) {
  return db.read((tx) => tx.all(sql`SELECT id, name FROM projects ORDER BY id`));
}

function pragma(db: DatabaseService, name: string) {
  return db.attached((orm) => orm.get<Record<string, unknown>>(sql.raw(`PRAGMA ${name}`)));
}

/** Pulls into `device` and returns it as it is once the pulled copy is active and checked. */
async function pulled(from: Device, device: Device): Promise<Device> {
  await device.sync.pull();
  const active = await device.restart();

  expect(await pragma(active.db, 'integrity_check')).toEqual({ integrity_check: 'ok' });
  expect(await projects(active.db)).toEqual(await projects(from.db));
  await active.discardRecovery();

  return active;
}

/** Chunks of `after` that `before` does not hold at the same index. */
function changedChunks(before: { chunks: string[] }, after: { chunks: string[] }) {
  return after.chunks.filter((hash, index) => before.chunks[index] !== hash);
}

describe('library sync', () => {
  test('a pushed library pulls into another device intact', async () => {
    const { opened } = await devices('bun', 'bun');
    const [a, b] = opened;

    await addProjects(a.db, 12_000);

    const pushed = await a.sync.push();

    expect(await a.sync.sync(pushed)).toEqual({
      action: 'nothing',
      manifest: pushed,
      local: pushed,
      version: expect.any(String)
    });

    const active = await pulled(a, b);

    // The pulled copy, rewritten by its activation, is still the copy both sides agree on.
    expect(await active.sync.sync(pushed)).toEqual({
      action: 'nothing',
      manifest: pushed,
      local: pushed,
      version: expect.any(String)
    });
  });

  test('a head that diverged from the agreed version is a conflict rather than a pull', async () => {
    const { remote, opened } = await devices('bun', 'bun', 'bun');
    const [a, b, c] = opened;

    await addProjects(a.db, 100);
    const base = await a.sync.from({}, { resolve: 'push' });
    const agreed = { last: base.manifest, version: base.version };
    const [moved, kept] = [await pulled(a, b), await pulled(a, c)];

    await addProjects(a.db, 100);
    expect((await a.sync.from(agreed)).action).toBe('push');

    remote.relationTo = 'diverged';
    await expect(moved.sync.from(agreed)).rejects.toMatchObject({ reason: 'sync.conflict' });
    // Choosing the remote side still takes it.
    expect((await moved.sync.from(agreed, { resolve: 'pull' })).action).toBe('pull');

    remote.relationTo = 'follows';
    expect((await kept.sync.from(agreed)).action).toBe('pull');
  });

  test('a head read behind the agreed version is retried later, neither pulled nor pushed over', async () => {
    const { remote, opened } = await devices('bun', 'bun', 'bun');
    const [a, b, c] = opened;

    await addProjects(a.db, 100);
    const base = await a.sync.from({}, { resolve: 'push' });
    const agreed = { last: base.manifest, version: base.version };
    const [lagging, changed] = [await pulled(a, b), await pulled(a, c)];

    await addProjects(a.db, 100);
    expect((await a.sync.from(agreed)).action).toBe('push');
    const head = await remote.get('head');

    remote.relationTo = 'behind';
    remote.reset();
    await expect(lagging.sync.from(agreed)).rejects.toMatchObject({
      kind: 'transient',
      reason: 'sync.remote_behind'
    });
    await addProjects(changed.db, 100);
    await expect(changed.sync.from(agreed, { resolve: 'push' })).rejects.toMatchObject({
      reason: 'sync.remote_behind'
    });
    expect(await remote.get('head')).toStrictEqual(head);
    expect([remote.uploaded, remote.downloaded]).toStrictEqual([0, 0]);

    // Once the read catches up, the change is pulled as usual.
    remote.relationTo = 'follows';
    expect((await lagging.sync.from(agreed)).action).toBe('pull');
  });

  test("a push refused over a head read as it was before this device's pending push is retried later", async () => {
    const { remote, opened } = await devices('bun');
    const [a] = opened;

    await addProjects(a.db, 100);
    const base = await a.sync.from({}, { resolve: 'push' });
    const before = { last: base.manifest, version: base.version };
    const stale = await remote.get('head');

    // The push lands, but the state saying so was never written.
    await addProjects(a.db, 100);
    const landed = await a.sync.from(before);
    const agreed = { ...before, pending: landed.manifest };

    remote.staleHead = stale;
    await expect(a.sync.from(agreed)).rejects.toMatchObject({
      kind: 'transient',
      reason: 'sync.remote_behind'
    });

    // Once the read shows it, the push is the agreed copy.
    remote.staleHead = undefined;
    expect(await a.sync.from(agreed)).toMatchObject({ action: 'nothing', version: landed.version });

    // A pending push the head does not show and nothing refuses is pushed again, as a store
    // whose reads do not lag sees one that never landed.
    await addProjects(a.db, 100);
    const next = { last: landed.manifest, version: landed.version, pending: 'interrupted' };

    expect((await a.sync.from(next)).action).toBe('push');
  });

  test('a small change moves only the chunks it touched', async () => {
    const { remote, opened } = await devices('bun', 'bun');
    const [a, b] = opened;

    await addProjects(a.db, 12_000);

    const base = await a.sync.push();
    const before = await remote.manifest();
    const active = await pulled(a, b);

    await a.db.transaction(['projects'], (tx) =>
      tx.run(sql`UPDATE projects SET name = 'Renamed' WHERE id = 6000`)
    );
    remote.reset();

    expect(await a.sync.sync(base)).toMatchObject({ action: 'push' });

    const after = await remote.manifest();
    const changed = changedChunks(before, after);

    expect(before.chunks.length).toBeGreaterThanOrEqual(3);
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.length).toBeLessThan(after.chunks.length);
    expect(remote.uploaded).toBe(new Set(changed).size);

    remote.reset();
    await pulled(a, active);
    expect(remote.downloaded).toBe(changed.length);
  });

  test('a library that shrinks and grows again round-trips', async () => {
    const { remote, opened } = await devices('bun', 'bun');
    let [a, b] = opened;

    await addProjects(a.db, 12_000);

    let last = await a.sync.push();

    b = await pulled(a, b);

    const full = (await remote.manifest()).pageCount;

    await a.db.transaction(['projects'], (tx) => tx.run(sql`DELETE FROM projects WHERE id > 100`));
    await a.db.attached((orm) => orm.run(sql`VACUUM`));
    ({ manifest: last } = await a.sync.sync(last));
    expect((await remote.manifest()).pageCount).toBeLessThan(full);
    b = await pulled(a, b);
    expect(await pragma(b.db, 'page_count')).toEqual(await pragma(a.db, 'page_count'));

    await addProjects(a.db, 20_000);
    await a.sync.sync(last);
    expect((await remote.manifest()).pageCount).toBeGreaterThan(full);
    await pulled(a, b);
  });

  test('of two devices swapping the head at once, one wins and the other conflicts', async () => {
    const { remote, opened } = await devices('bun', 'bun', 'bun');
    const [a, b, c] = opened;

    await addProjects(a.db, 1000);

    const base = await a.sync.push();

    const writers = [a, await pulled(a, b)];

    for (const [index, device] of writers.entries())
      await device.db.transaction(['projects'], (tx) =>
        tx.run(sql`UPDATE projects SET name = ${`Device ${index}`} WHERE id = 1`)
      );

    // Both pushes read the same head before either swaps it.
    const arrived = Promise.withResolvers<void>();
    let waiting = writers.length;

    remote.beforeHead = async () => {
      if (--waiting === 0) arrived.resolve();

      await arrived.promise;
    };

    const results = await Promise.allSettled(writers.map((device) => device.sync.sync(base)));

    remote.beforeHead = undefined;

    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((result) => result.status === 'rejected')?.reason).toMatchObject({
      reason: 'sync.conflict'
    });

    const winner = writers[results.findIndex(({ status }) => status === 'fulfilled')];

    await pulled(winner, c);
  });

  test('a push interrupted before the head swap leaves the previous copy whole', async () => {
    const { remote, opened } = await devices('bun', 'bun');
    const [a, b] = opened;

    await addProjects(a.db, 1000);

    const base = await a.sync.push();
    const head = await remote.get('head');
    const before = await projects(a.db);

    await a.db.transaction(['projects'], (tx) =>
      tx.run(sql`UPDATE projects SET name = 'Unpublished' WHERE id = 1`)
    );
    remote.beforeHead = async () => {
      throw new Error('Connection lost');
    };
    await expect(a.sync.sync(base)).rejects.toThrow('Connection lost');
    remote.beforeHead = undefined;

    expect(await remote.get('head')).toStrictEqual(head);
    const kept = await b.sync.pull().then(() => b.restart());

    expect(await projects(kept.db)).toEqual(before);
    await kept.discardRecovery();
    // The retry finds its chunks already uploaded and publishes the change.
    expect(await a.sync.sync(base)).toMatchObject({ action: 'push' });
    await pulled(a, kept);
  });
});

test.each<Host>(['bun'])(
  'what a participant removes leaves no trace in the %s image and stays on the device',
  async (host) => {
    const { remote, opened } = await devices(host);
    const [a] = opened;
    const secret = `secret-${crypto.randomUUID()}`;
    const kept = () =>
      a.db.read((tx) =>
        tx.all(sql`SELECT value FROM preferences WHERE scope = ${DeviceSecrets.scope}`)
      );

    await addProjects(a.db, 100);
    await a.db.transaction([], (tx) =>
      tx.run(
        sql`INSERT INTO preferences(scope, key, value) VALUES (${DeviceSecrets.scope}, 'key', ${JSON.stringify(secret)})`
      )
    );
    await a.sync.push();

    const latin1 = new TextDecoder('latin1');
    const image = (
      await Promise.all(
        (await remote.manifest()).chunks.map(async (hash) =>
          latin1.decode((await remote.get(`chunks/${hash}`))!.bytes)
        )
      )
    ).join('');
    const [project] = await a.db.read((tx) =>
      tx.all<{ name: string }>(sql`SELECT name FROM projects LIMIT 1`)
    );

    expect(image.includes(secret)).toBe(false);
    expect(image.includes(project!.name)).toBe(true);
    expect(await kept()).toEqual([{ value: JSON.stringify(secret) }]);
  }
);

test('a pulled copy replaces what the device kept, as a restored backup does', async () => {
  const { opened } = await devices('bun', 'bun');
  const [a, b] = opened;

  await b.db.transaction([], (tx) =>
    tx.run(
      sql`INSERT INTO preferences(scope, key, value) VALUES (${DeviceSecrets.scope}, 'key', '"b"')`
    )
  );
  await addProjects(a.db, 10);
  await a.sync.push();

  const active = await pulled(a, b);

  expect(
    await active.db.read((tx) =>
      tx.all(sql`SELECT key FROM preferences WHERE scope = ${DeviceSecrets.scope}`)
    )
  ).toEqual([]);
});

test('the browser neither sends nor replaces its library', async () => {
  const { remote, opened } = await devices('bun', 'web');
  const [a, b] = opened;

  await addProjects(b.db, 10);

  for (const attempt of [() => b.sync.push(), () => b.sync.sync(undefined)])
    await expect(attempt()).rejects.toMatchObject({
      kind: 'unsupported',
      reason: 'sync.unavailable'
    });

  expect(await remote.get('head')).toBeUndefined();

  await addProjects(a.db, 100);
  await a.sync.push();

  await expect(b.sync.pull()).rejects.toMatchObject({ reason: 'sync.unavailable' });
  expect(await projects(b.db)).toHaveLength(10);
});

/** Publishes `bytes` as the remote library, as another device would, bypassing its checks. */
async function publish(remote: RemoteStore, bytes: Uint8Array, pageSize: number) {
  const chunks: string[] = [];

  for (let offset = 0, index = 0; offset < bytes.length; offset += 1 << 20, index++) {
    const chunk = remoteChunk(index, bytes.slice(offset, offset + (1 << 20)));
    const hash = await sha256(chunk);

    await remote.put(`chunks/${hash}`, chunk);
    chunks.push(hash);
  }

  const manifest = encodeManifest({ pageSize, pageCount: bytes.length / pageSize, chunks });
  const hash = await sha256(manifest);
  const head = await remote.get('head');

  await remote.put(`manifests/${hash}`, manifest);
  await remote.put('head', new TextEncoder().encode(hash), head?.version ?? 'absent');
}

/** The remote image as one file, assembled from its chunks. */
async function remoteImage(remote: CountingStore): Promise<Uint8Array> {
  const parts = await Promise.all(
    (await remote.manifest()).chunks.map(
      async (hash) => (await remote.get(`chunks/${hash}`))!.bytes
    )
  );

  return Buffer.concat(parts);
}

test.each<[string, (a: Device, remote: CountingStore) => Promise<void>]>([
  [
    'with another schema',
    async (a, remote) => {
      const pageSize = Number((await pragma(a.db, 'page_size'))!.page_size);
      const path = `${a.path}.intruder`;

      await a.db.attached((orm) => orm.run(sql`VACUUM INTO ${path}`));

      const other = await Db.open(path);

      other.orm.run(sql`CREATE TABLE intruder(id INTEGER PRIMARY KEY)`);
      other.close();
      await publish(remote, await Bun.file(path).bytes(), pageSize);
    }
  ],
  [
    'with corrupt pages',
    async (a, remote) => {
      const pageSize = Number((await pragma(a.db, 'page_size'))!.page_size);
      const bytes = await remoteImage(remote);

      // Pages past the schema's overwritten: the tables' b-trees no longer parse.
      bytes.fill(0xa5, pageSize * 2, pageSize * 6);
      await publish(remote, bytes, pageSize);
    }
  ]
])('a pulled copy %s is refused before it can replace the library', async (_, damage) => {
  const { remote, opened } = await devices('bun', 'bun');
  const [a, b] = opened;

  await addProjects(a.db, 1000);
  await addProjects(b.db, 10);
  await a.sync.push();
  await damage(a, remote);

  await expect(b.sync.pull()).rejects.toMatchObject({ kind: 'invalid_input' });

  const kept = await b.restart();

  expect(await projects(kept.db)).toHaveLength(10);
  expect(await pragma(kept.db, 'integrity_check')).toEqual({ integrity_check: 'ok' });
});

test('the remote stores page 1 in rollback mode while the library stays in WAL mode', async () => {
  const { remote, opened } = await devices('bun', 'bun');
  const [a, b] = opened;
  const format = async (bytes: Promise<Uint8Array>) => [...(await bytes).subarray(18, 20)];

  await addProjects(a.db, 100);
  await a.sync.push();

  const [first] = (await remote.manifest()).chunks;

  expect(await format(remote.get(`chunks/${first}`).then((stored) => stored!.bytes))).toEqual([
    1, 1
  ]);
  expect(await format(Bun.file(a.path).bytes())).toEqual([2, 2]);

  const active = await pulled(a, b);

  expect(await pragma(active.db, 'journal_mode')).toEqual({ journal_mode: 'wal' });
  expect(await format(Bun.file(active.path).bytes())).toEqual([2, 2]);
});

test.each<[string | undefined, string | undefined, string, SyncAction, string?]>([
  [undefined, undefined, 'a', 'push'],
  [undefined, 'a', 'a', 'nothing'],
  [undefined, 'b', 'a', 'conflict'],
  ['a', 'a', 'a', 'nothing'],
  ['a', 'a', 'b', 'push'],
  ['a', 'b', 'a', 'pull'],
  ['a', 'b', 'b', 'nothing'],
  ['a', 'b', 'c', 'conflict'],
  ['a', undefined, 'a', 'push'],
  ['a', undefined, 'b', 'push'],
  // A start rewrote the agreed copy to `a2`: that is no edit of this device's own.
  ['a', 'a', 'a2', 'nothing', 'a2'],
  ['a', 'a', 'b', 'push', 'a2'],
  ['a', 'b', 'a2', 'pull', 'a2'],
  ['a', 'b', 'c', 'conflict', 'a2']
])(
  'decide(last %s, remote %s, local %s) is %s with the local copy agreed as %s',
  (last, remote, local, action, agreedLocal) => {
    expect(decide(last, remote, local, agreedLocal)).toBe(action);
  }
);

test.each([24, 40, 92, 96])(
  'page 1 bytes that differ only in header field %i store equally',
  (offset) => {
    const image = () => new Uint8Array(512).fill(7);
    const other = image();

    other.set([0x00, 0x2d, 0xe2, 0x1c], offset);

    expect(remoteChunk(0, other)).toEqual(remoteChunk(0, image()));
  }
);

test('a library larger than a managed backup syncs', async () => {
  const { opened } = await devices('bun', 'bun');
  const [a, b] = opened;

  // 72 values of 1 MiB: past the 64 MiB a managed backup holds.
  await a.db.transaction([], (tx) =>
    tx.run(sql`
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 72)
      INSERT INTO preferences(scope, key, value)
      SELECT 'sync-test.bulk', i, json_quote(hex(randomblob(524288))) FROM n`)
  );
  expect(Bun.file(a.path).size).toBeGreaterThan(MAX_BACKUP_BYTES);

  await a.sync.push();

  const bulk = (db: DatabaseService) =>
    db.read((tx) =>
      tx.all(sql`SELECT key, length(value) FROM preferences WHERE scope = 'sync-test.bulk'`)
    );
  const active = await pulled(a, b);

  expect(await bulk(active.db)).toEqual(await bulk(a.db));
  expect(await bulk(active.db)).toHaveLength(72);
});
