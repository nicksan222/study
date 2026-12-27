import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';

import { DatabaseService } from '#core/database';
import { WasmSqlite, WebDatabaseModule } from '#core/database/web';
import { projects } from '#schema';
import { Content, emptyScope, ScopeOwner } from '#test/backup-participants';
import { BrowserStorage, BrowserWasmSqlite } from '#test/browser-storage';
import { removeDatabase, temporaryDatabase } from '#test/database-files';

import { DatabaseTestingModule } from '../../../../test/testing/database-testing.module.ts';
import { BackupsService } from '../backups.service.ts';
import { BunBackupsModule } from '../bun/bun-backups.module.ts';
import { WebBackupsModule } from './web-backups.module.ts';

const path = '/library.db';

async function open(host: 'web' | 'desktop', databasePath = path) {
  const builder = Test.createTestingModule({
    imports:
      host === 'web'
        ? [DatabaseTestingModule.forRoot(databasePath, WebDatabaseModule), WebBackupsModule]
        : [DatabaseTestingModule.forRoot(databasePath), BunBackupsModule],
    providers: [ScopeOwner, Content]
  });

  if (host === 'web') builder.overrideProvider(WasmSqlite).useClass(BrowserWasmSqlite);

  const module = await builder.compile();

  module.useLogger(false);
  await module.init();

  const db = module.get(DatabaseService);

  return {
    module,
    backups: module.get(BackupsService),
    names: () =>
      db.transaction([], async (tx) =>
        (await tx.select({ name: projects.name }).from(projects).all()).map(({ name }) => name)
      ),
    add: (...names: string[]) =>
      db.transaction([], async (tx) => {
        await tx
          .insert(projects)
          .values(names.map((name) => ({ name, created_at: 1n, updated_at: 1n })))
          .run();
      })
  };
}

type App = Awaited<ReturnType<typeof open>>;

async function acceptRestore({ backups }: App, id: Parameters<BackupsService['delete']>[0]) {
  const { token, target, backup } = await backups.previewRestore(id);

  return backups.accept({
    token,
    target,
    backupId: id,
    sha256: backup.sha256,
    acknowledgeReplacement: true
  });
}

describe('backups in the browser', () => {
  let storage: BrowserStorage;
  let unmount: () => void;

  const mount = (next: BrowserStorage) => {
    unmount();
    storage = next;
    unmount = storage.mount();
  };

  beforeEach(() => {
    unmount = () => {};
    mount(new BrowserStorage());
  });

  afterEach(() => unmount());

  /** A library named "Current" with a restore of "Backed up" accepted and its tab closed. */
  async function restoreAccepted() {
    const app = await open('web');

    await app.add('Backed up');

    const { id } = await app.backups.create();

    await app.add('Current');
    expect(await acceptRestore(app, id)).toMatchObject({ state: 'restart-required' });
    await app.module.close();

    return id;
  }

  it('creates, lists, exports, imports and deletes backups that outlive the tab', async () => {
    let app = await open('web');

    await app.add('Backed up');
    const manifest = await app.backups.create();

    expect(manifest).toMatchObject({ scope: emptyScope, credentials: 'excluded' });

    const imported = await app.backups.import(await app.backups.read(manifest.id));

    await app.module.close();
    app = await open('web');
    expect((await app.backups.list()).map(({ id }) => id).sort()).toEqual(
      [manifest.id, imported.id].sort()
    );
    await app.backups.delete(imported.id);
    expect(await app.backups.list()).toEqual([{ ...manifest, schemaCompatible: true }]);
    await expect(app.backups.import('AAAA')).rejects.toMatchObject({ kind: 'invalid_input' });
    await app.module.close();
  });

  it('restores at the next start and keeps the replaced library until it is discarded', async () => {
    const id = await restoreAccepted();
    const app = await open('web');

    expect(await app.names()).toEqual(['Backed up']);
    expect(await app.backups.status()).toEqual({
      state: 'applied',
      backupId: id,
      recoveryCopy: true
    });
    await app.backups.discardRecovery();
    expect(await app.backups.status()).toMatchObject({ state: 'idle', recoveryCopy: false });
    await app.module.close();
  });

  it('completes a restore interrupted at any write', { timeout: 60_000 }, async () => {
    await restoreAccepted();

    const accepted = storage.copy();
    const interrupted: BrowserStorage[] = [];

    storage.changed = () => interrupted.push(storage.copy());
    await (await open('web')).module.close();
    expect(interrupted.length).toBeGreaterThan(5);

    for (const left of [accepted, ...interrupted]) {
      mount(left);

      const app = await open('web');

      expect(await app.names()).toEqual(['Backed up']);
      expect(await app.backups.status()).toMatchObject({ state: 'applied', recoveryCopy: true });
      await app.module.close();
    }
  });

  it('opens a whole library after accepting a restore is interrupted at any write', async () => {
    let app = await open('web');

    await app.add('Backed up');

    const { id } = await app.backups.create();

    await app.add('Current');

    const interrupted: BrowserStorage[] = [];

    storage.changed = () => interrupted.push(storage.copy());
    await acceptRestore(app, id);
    storage.changed = undefined;
    await app.module.close();
    expect(interrupted.length).toBeGreaterThan(5);

    for (const left of interrupted) {
      mount(left);
      app = await open('web');

      const { state } = await app.backups.status();

      expect(await app.names()).toEqual(
        state === 'applied' ? ['Backed up'] : ['Backed up', 'Current']
      );
      expect(['idle', 'applied']).toContain(state);
      expect(await app.backups.list()).toHaveLength(1);
      await app.module.close();
    }
  });

  it('keeps the current library when the restored one does not fit', async () => {
    const source = await open('web');

    await source.add(...Array.from({ length: 5000 }, (_, at) => `Project ${at} `.padEnd(100, 'x')));
    const large = await source.backups.read((await source.backups.create()).id);

    await source.module.close();
    mount(new BrowserStorage());

    let app = await open('web');

    await app.add('Current');
    const empty = storage.used;

    await acceptRestore(app, (await app.backups.import(large)).id);
    await app.module.close();
    // Room for the recovery copy and nothing for the difference to the larger library.
    storage.quota = storage.used + empty + 16_384;
    app = await open('web');
    expect(await app.names()).toEqual(['Current']);
    expect(await app.backups.status()).toMatchObject({
      state: 'activation-failed',
      recoveryCopy: false
    });
    await app.module.close();
  });

  it('leaves nothing behind when a backup does not fit', async () => {
    const app = await open('web');

    await app.add('Current');
    const before = storage.used;

    storage.quota = before + 16_384;
    await expect(app.backups.create()).rejects.toMatchObject({ kind: 'invalid_input' });
    expect(await app.backups.list()).toEqual([]);
    expect(storage.used).toBeLessThanOrEqual(before);
    storage.quota = Infinity;
    await app.backups.create();
    await app.module.close();
  });

  it.each([
    ['web', 'desktop'],
    ['desktop', 'web']
  ] as const)('restores a backup made on %s to %s', async (from, to) => {
    const file = temporaryDatabase();
    const location = { web: path, desktop: file };

    try {
      const source = await open(from, location[from]);

      await source.add('Backed up');
      const artifact = await source.backups.read((await source.backups.create()).id);

      await source.module.close();

      let target = await open(to, location[to]);

      await acceptRestore(target, (await target.backups.import(artifact)).id);
      await target.module.close();
      target = await open(to, location[to]);
      expect(await target.names()).toEqual(['Backed up']);
      expect(await target.backups.status()).toMatchObject({ state: 'applied' });
      await target.module.close();
    } finally {
      await removeDatabase(file);
    }
  });
});
