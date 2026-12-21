import { Global, Module } from '@nestjs/common';
import type { ModuleMetadata } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { BackupParticipant, BackupParticipants } from '#core/backups';
import { Clock } from '#core/clock';
import { studyConfig } from '#core/config';
import type { Transaction } from '#core/database';
import { DatabaseModule, DatabaseService } from '#core/database';
import { WebDatabaseModule } from '#core/database/web';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { temporaryTestDirectory } from '../../test/testing/support/resources.ts';
import { BunSyncModule } from './bun/index.ts';
import { decide, remoteChunk } from './support/manifest.ts';
import type { SyncAction } from './support/manifest.ts';
import { MemoryRemoteStore } from './support/memory-remote-store.ts';
import type { RemoteStore } from './support/remote-store.ts';
import { SyncEngine } from './sync-engine.service.ts';
import { WebSyncModule } from './web/index.ts';

/** Counts chunk transfers and can hold a head swap until a test releases it. */
class CountingStore extends MemoryRemoteStore {
  uploaded = 0;
  downloaded = 0;
  beforeHead?: () => Promise<void>;

  override async put(name: string, bytes: Uint8Array, ifVersion?: string): Promise<string> {
    if (name.startsWith('chunks/')) this.uploaded++;

    if (name === 'head') await this.beforeHead?.();

    return super.put(name, bytes, ifVersion);
  }

  override async get(name: string) {
    if (name.startsWith('chunks/')) this.downloaded++;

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
  sync(last: string | undefined): ReturnType<SyncEngine['sync']>;
  push(): Promise<string>;
  pull(): Promise<string>;
}

interface Device {
  readonly sync: DeviceSync;
  readonly db: DatabaseService;
  readonly path: string;
  /** Closes and reopens the library, which activates a pulled copy on Bun. */
  restart(): Promise<Device>;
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
    sync: (last) => engine.sync(remote, last),
    push: () => engine.push(remote),
    pull: () => engine.pull(remote)
  };
}

const hosts = {
  async bun(remote: RemoteStore, path: string): Promise<Device> {
    const module = await start([DatabaseTestingModule.forRoot(path), BunSyncModule]);

    return {
      sync: bound(module, remote),
      db: module.get(DatabaseService),
      path,
      restart: async () => {
        await module.close();
        modules.delete(module);

        return hosts.bun(remote, path);
      }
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
      restart: async () => device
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

    expect(await a.sync.sync(pushed)).toEqual({ action: 'nothing', manifest: pushed });

    const active = await pulled(a, b);

    // The pulled copy, rewritten by its activation, is still the copy both sides agree on.
    expect(await active.sync.sync(pushed)).toEqual({ action: 'nothing', manifest: pushed });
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
    // The retry finds its chunks already uploaded and publishes the change.
    expect(await a.sync.sync(base)).toMatchObject({ action: 'push' });
    await pulled(a, kept);
  });
});

test('a library pushed from the browser pulls into the desktop intact', async () => {
  const { opened } = await devices('web', 'bun');
  const [a, b] = opened;

  await addProjects(a.db, 12_000);

  const pushed = await a.sync.push();

  expect(await a.sync.sync(pushed)).toEqual({ action: 'nothing', manifest: pushed });
  await pulled(a, b);
});

test.each<Host>(['bun', 'web'])(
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

test('the browser refuses to apply a pulled copy and keeps its library', async () => {
  const { opened } = await devices('bun', 'web');
  const [a, b] = opened;

  await addProjects(a.db, 100);
  await a.sync.push();

  await expect(b.sync.pull()).rejects.toMatchObject({
    kind: 'unsupported',
    reason: 'sync.apply_unavailable'
  });
  expect(await pragma(b.db, 'integrity_check')).toEqual({ integrity_check: 'ok' });
  expect(await projects(b.db)).toEqual([]);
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

test.each<[string | undefined, string | undefined, string, SyncAction]>([
  [undefined, undefined, 'a', 'push'],
  [undefined, 'a', 'a', 'nothing'],
  [undefined, 'b', 'a', 'conflict'],
  ['a', 'a', 'a', 'nothing'],
  ['a', 'a', 'b', 'push'],
  ['a', 'b', 'a', 'pull'],
  ['a', 'b', 'b', 'nothing'],
  ['a', 'b', 'c', 'conflict'],
  ['a', undefined, 'a', 'push'],
  ['a', undefined, 'b', 'push']
])('decide(last %s, remote %s, local %s) is %s', (last, remote, local, action) => {
  expect(decide(last, remote, local)).toBe(action);
});

test.each([24, 40, 92, 96])(
  'page 1 bytes that differ only in header field %i store equally',
  (offset) => {
    const image = () => new Uint8Array(512).fill(7);
    const other = image();

    other.set([0x00, 0x2d, 0xe2, 0x1c], offset);

    expect(remoteChunk(0, other)).toEqual(remoteChunk(0, image()));
  }
);
