import { createTestApp } from '@study/server/testing';
import { expect, test } from 'vite-plus/test';

import { syncServer } from '../../../test/testing/support/index.ts';
import { tursoPlatform } from '../strategies/turso-platform.stub.ts';
import { TursoPlatform } from '../strategies/turso-provisioning.strategy.ts';
import { SyncService } from './sync.service.ts';

const hostname = 'study-alex-school.turso.io';

const database = {
  Name: 'study-alex',
  Hostname: hostname,
  DbId: '0eb771dd-6910-11ee-8553-eaa7715aeaf2',
  group: 'default'
};

/** The platform provisions Alex's database once; later lookups find it. */
function platform() {
  return tursoPlatform
    .start()
    .always('organizations', { body: [{ slug: 'school', type: 'personal' }] })
    .once('lookup', { status: 404, error: { error: 'database not found' } })
    .always('lookup', { body: { database } })
    .once('create', { body: { database } })
    .always('token', { body: { jwt: 'database-only' } });
}

/** A device signed in as Alex whose provisioning and replication stay on this machine. */
async function device(api: { url: URL }, remote: { url: string }) {
  const local = new TursoPlatform();

  local.baseUrl = new URL('/v1/', api.url).href;
  local.syncUrl = () => remote.url;

  const app = await createTestApp({
    configure: (builder) => builder.overrideProvider(TursoPlatform).useValue(local)
  });

  await app.client.settings.saveAppSettings({
    ...(await app.client.settings.appSettings({})),
    username: 'alex'
  });

  return Object.assign(app, { sync: () => app.get(SyncService).sync() });
}

const connect = { provider: 'turso', platformKey: 'platform-key' } as const;

test('devices that join the same database converge on what either writes', async () => {
  await using api = platform();
  await using remote = await syncServer();
  await using laptop = await device(api, remote);
  await using phone = await device(api, remote);

  await expect(laptop.client.sync.connect(connect)).resolves.toEqual({
    status: 'connected',
    hostname
  });
  await expect(phone.client.sync.connect(connect)).resolves.toEqual({
    status: 'confirmation_required',
    hostname
  });
  await phone.client.sync.connect({ ...connect, confirmedHostname: hostname });

  const physics = await laptop.client.projects.create({ name: 'Physics' });

  const show = async (tag: string) => {
    for (const [n, d] of [
      ['laptop', laptop],
      ['phone', phone]
    ] as const)
      console.log(
        tag,
        n,
        JSON.stringify(await d.client.sync.status({}), (_k, v) =>
          typeof v === 'bigint' ? String(v) : v
        ),
        (await d.client.projects.list({ limit: 10 })).items.map((i) => i.name)
      );
  };

  await show('A');
  await laptop.sync();
  await show('B');
  await phone.sync();
  await show('C');
  await phone.client.projects.create({ name: 'Chemistry' });
  await phone.sync();
  await show('D');
  await laptop.sync();
  await show('E');

  for (const { client } of [laptop, phone]) {
    const { items } = await client.projects.list({ limit: 10 });

    expect(items.map(({ name }) => name).toSorted()).toStrictEqual(['Chemistry', 'Physics']);
    expect(items).toContainEqual(physics);
    expect(await client.sync.status({})).toMatchObject({ database: 'study-alex', failing: false });
  }
});

test('an unreachable database fails sync until the library disconnects, keeping its data', async () => {
  await using api = platform();
  // Nothing listens on the discard port.
  await using laptop = await device(api, { url: 'http://127.0.0.1:9' });

  await laptop.client.sync.connect(connect);
  await laptop.client.projects.create({ name: 'Physics' });

  expect(await laptop.client.sync.status({})).toMatchObject({ failing: true });

  await laptop.client.sync.disconnect({});

  expect(await laptop.client.sync.status({})).toStrictEqual({
    database: null,
    lastSyncedAt: null,
    failing: false
  });
  expect((await laptop.client.projects.list({ limit: 10 })).items).toHaveLength(1);
});
