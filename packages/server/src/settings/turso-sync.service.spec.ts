import { createClient } from '@tursodatabase/api';
import { expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { sql } from '#core/database/index';
import type { HttpFetch } from '#core/http/http-fetch.service';
import { removeDatabase, temporaryDatabase } from '#test/database-files';
import { openSettingsModule } from '#test/settings-testing';

import { SettingsController } from './settings.controller.ts';
import { tursoPlatform } from './strategies/turso-platform.stub.ts';

test('confirms an existing database, retries offline with a scoped token and forgets it on disconnect', async () => {
  const databasePath = temporaryDatabase();
  const hostname = 'study-alex-school.turso.io';
  const accessToken = 'platform-key';
  const authToken = 'database-only';
  const requests: Request[] = [];
  const resumed = Promise.withResolvers<void>();
  let attempts = 0;
  const http: HttpFetch = {
    async fetch(input, init) {
      const request = new Request(input, init);
      const url = new URL(request.url);

      requests.push(request);

      if (url.hostname === hostname && ++attempts === 2) resumed.resolve();

      throw new Error('offline');
    }
  };
  await using platform = tursoPlatform
    .start()
    .always('organizations', { body: { organizations: [{ slug: 'school' }] } })
    .always('lookup', {
      body: {
        database: {
          Name: 'study-alex',
          Hostname: hostname,
          DbId: '0eb771dd-6910-11ee-8553-eaa7715aeaf2'
        }
      }
    })
    .always('token', { body: { jwt: authToken } });
  const settings = {
    databasePath,
    http,
    tursoPlatform: {
      client: (config: Parameters<typeof createClient>[0]) =>
        createClient({ ...config, baseUrl: new URL('/v1/', platform.url).href })
    }
  };
  let module = await openSettingsModule(settings);

  try {
    const controller = module.get(SettingsController);
    const database = module.get(DatabaseService);

    await controller.saveAppSettings({ ...(await controller.appSettings()), username: 'alex' });

    await expect(controller.connectTurso({ accessToken })).resolves.toStrictEqual({
      status: 'confirmation_required',
      hostname
    });
    expect(platform.requests().map(({ route }) => route)).toStrictEqual([
      'organizations',
      'lookup'
    ]);
    expect(attempts).toBe(0);
    await expect(
      controller.connectTurso({ accessToken, confirmedHostname: hostname })
    ).resolves.toStrictEqual({ status: 'connected' });
    await expect(controller.tursoStatus()).resolves.toStrictEqual({ status: 'retrying', hostname });
    expect(requests.at(-1)?.headers.get('authorization')).toBe('Bearer ' + authToken);

    const rows = await database.read((tx) => tx.orm.all(sql`SELECT * FROM preferences`));

    expect(JSON.stringify(rows)).not.toContain(accessToken);
    expect(JSON.stringify(rows)).not.toContain(authToken);
    const device = await database.openDevice();
    const local = await device.transaction((tx) => tx.orm.all(sql`SELECT * FROM preferences`));

    expect(JSON.stringify(local)).not.toContain(accessToken);
    expect(JSON.stringify(local)).toContain(authToken);

    await controller.saveAppSettings({ ...(await controller.appSettings()), username: 'robin' });
    await module.close();
    module = await openSettingsModule(settings);
    await resumed.promise;
    const reopened = module.get(SettingsController);

    await expect(reopened.tursoStatus()).resolves.toMatchObject({ hostname });
    await reopened.disconnectTurso();
    await expect(reopened.tursoStatus()).resolves.toStrictEqual({
      status: 'disconnected',
      database: 'study-alex'
    });
    const after = await (
      await module.get(DatabaseService).openDevice()
    ).transaction((tx) => tx.orm.all(sql`SELECT * FROM preferences`));

    expect(JSON.stringify(after)).not.toContain(authToken);

    await module.close();
    module = await openSettingsModule(settings);
    const disconnected = module.get(SettingsController);

    await module
      .get(DatabaseService)
      .transaction([], (tx) =>
        tx.orm.run(
          sql`INSERT INTO preferences(scope, key, value) VALUES('private.sync','conflict','true')`
        )
      );
    const sent = attempts;

    await disconnected.connectTurso({ accessToken });
    await expect(disconnected.tursoStatus()).resolves.toStrictEqual({ status: 'paused', hostname });
    expect(
      platform
        .requests()
        .slice(-2)
        .map(({ route }) => route)
    ).toStrictEqual(['lookup', 'token']);
    expect(platform.requests('token').at(-1)?.params.name).toBe('study-alex');
    expect(attempts).toBe(sent);
  } finally {
    await module.close();

    await removeDatabase(databasePath);
  }
});
