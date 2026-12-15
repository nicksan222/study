import { createClient } from '@tursodatabase/api';
import { expect, test } from 'vite-plus/test';

import type { ProvisioningRequest } from './database-provisioning.strategy.ts';
import { tursoPlatform } from './turso-platform.stub.ts';
import { TursoPlatform, TursoProvisioningStrategy } from './turso-provisioning.strategy.ts';

const databaseName = 'study-alex';

const hostname = 'study-alex-school.turso.io';

const organizations = { body: { organizations: [{ slug: 'school' }] } };

const created = { Name: databaseName, Hostname: hostname, group: 'default' };

const database = { ...created, DbId: '0eb771dd-6910-11ee-8553-eaa7715aeaf2' };

const missing = { status: 404, error: { error: 'database not found' } };

type Platform = ReturnType<typeof tursoPlatform.start>;

/** Provisions Alex's database against the stub platform over real HTTP. */
function provision(platform: Platform, request: Partial<ProvisioningRequest> = {}) {
  const local = new TursoPlatform();

  local.client = (config) =>
    createClient({ ...config, baseUrl: new URL('/v1/', platform.url).href });

  return new TursoProvisioningStrategy(local).provision('platform-key', {
    database: databaseName,
    ...request
  });
}

/** The routes the platform answered, in request order. */
const calls = (platform: Platform) => platform.requests().map(({ route }) => route);

test('creates a missing Study database and returns only database-scoped credentials', async () => {
  await using platform = tursoPlatform
    .start()
    .once('organizations', organizations)
    .once('lookup', missing)
    .once('create', { body: { database: created } })
    .once('token', { body: { jwt: 'database-only' } });

  await expect(provision(platform)).resolves.toStrictEqual({
    status: 'ready',
    database: databaseName,
    hostname,
    url: 'turso://' + hostname,
    authToken: 'database-only'
  });

  expect(calls(platform)).toStrictEqual(['organizations', 'lookup', 'create', 'token']);
  expect(platform.requests('lookup')[0]!.params).toStrictEqual({
    org: 'school',
    name: databaseName
  });
  expect(platform.requests('create')[0]!.body).toStrictEqual({
    name: databaseName,
    group: 'default',
    use_tursodb: true
  });

  for (const { headers } of platform.requests())
    expect(headers.get('authorization')).toBe('Bearer platform-key');
});

test('requires confirmation of the exact existing host before minting credentials', async () => {
  await using platform = tursoPlatform
    .start()
    .always('organizations', organizations)
    .always('lookup', { body: { database } })
    .once('token', { body: { jwt: 'existing' } });

  await expect(provision(platform)).resolves.toEqual({ status: 'confirmation_required', hostname });
  await expect(provision(platform, { confirmedHostname: 'different.turso.io' })).resolves.toEqual({
    status: 'confirmation_required',
    hostname
  });
  expect(platform.requests('token')).toHaveLength(0);

  await expect(provision(platform, { confirmedHostname: hostname })).resolves.toMatchObject({
    status: 'ready',
    authToken: 'existing'
  });
  expect(platform.requests('token')[0]!.params.name).toBe(databaseName);
});

test('rejects legacy and unidentified engines before minting credentials', async () => {
  for (const found of [created, { ...created, DbId: '0eb771dd-6906-11ee-8553-eaa7715aeaf2' }]) {
    await using platform = tursoPlatform
      .start()
      .once('organizations', organizations)
      .once('lookup', { body: { database: found } });

    await expect(provision(platform, { confirmedHostname: hostname })).rejects.toMatchObject({
      kind: 'config'
    });
    expect(calls(platform)).toStrictEqual(['organizations', 'lookup']);
    expect(platform.unexpected).toHaveLength(0);
  }
});

test('does not recreate a missing confirmed database or claim a concurrent creation', async () => {
  await using platform = tursoPlatform
    .start()
    .always('organizations', organizations)
    .always('lookup', missing)
    .once('create', { status: 409, error: { error: 'database already exists' } });

  await expect(provision(platform, { confirmedHostname: hostname })).rejects.toMatchObject({
    kind: 'config'
  });
  expect(platform.requests('create')).toHaveLength(0);

  await expect(provision(platform)).rejects.toMatchObject({ kind: 'config' });
  expect(platform.requests('create')).toHaveLength(1);
  expect(platform.requests('token')).toHaveLength(0);
});

test('recovers the original name from a legacy pinned hostname', async () => {
  await using platform = tursoPlatform
    .start()
    .once('organizations', organizations)
    .once('lookup', { body: { database } })
    .once('token', { body: { jwt: 'existing' } });

  await expect(
    provision(platform, {
      database: 'study-robin',
      confirmedHostname: hostname,
      recoverLegacyName: true
    })
  ).resolves.toMatchObject({ status: 'ready', database: databaseName, hostname });
  expect(platform.requests('lookup')[0]?.params.name).toBe(databaseName);
});

test('refuses ambiguous organizations and untrusted database destinations', async () => {
  await using ambiguous = tursoPlatform
    .start()
    .once('organizations', { body: { organizations: [{ slug: 'first' }, { slug: 'second' }] } });

  await expect(provision(ambiguous)).rejects.toMatchObject({ kind: 'config' });
  expect(calls(ambiguous)).toStrictEqual(['organizations']);

  for (const invalid of [
    { Hostname: 'example.org' },
    { Name: 'unrelated' },
    { group: 'another' },
    { database_type: 'libsql' }
  ]) {
    await using platform = tursoPlatform
      .start()
      .once('organizations', organizations)
      .once('lookup', { body: { database: { ...database, ...invalid } } });

    await expect(provision(platform, { confirmedHostname: hostname })).rejects.toMatchObject({
      kind: 'config'
    });
    expect(calls(platform)).toStrictEqual(['organizations', 'lookup']);
  }
});

test('does not expose failed platform responses or interpret errors as missing databases', async () => {
  await using platform = tursoPlatform
    .start()
    .once('organizations', organizations)
    .once('lookup', new Response('platform-key', { status: 503 }));

  await expect(provision(platform)).rejects.toMatchObject({
    kind: 'transient',
    message: expect.not.stringContaining('platform-key')
  });
  expect(calls(platform)).toStrictEqual(['organizations', 'lookup']);
});

test('rejects malformed or echoed platform credentials', async () => {
  await using platform = tursoPlatform
    .start()
    .always('organizations', organizations)
    .always('lookup', { body: { database } })
    .once('token', { body: {} }, { body: { jwt: '' } }, { body: { jwt: 'platform-key' } });

  for (let attempt = 0; attempt < 3; attempt++)
    await expect(provision(platform, { confirmedHostname: hostname })).rejects.toMatchObject({
      kind: 'config',
      message: expect.not.stringContaining('platform-key')
    });

  expect(platform.requests('token')).toHaveLength(3);
});
