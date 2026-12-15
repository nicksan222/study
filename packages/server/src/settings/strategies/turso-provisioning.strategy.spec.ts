import { createClient } from '@tursodatabase/api';
import { afterEach, expect, test } from 'vite-plus/test';

import { TursoPlatform, TursoProvisioningStrategy } from './turso-provisioning.strategy.ts';

const databaseName = 'study-alex';

const hostname = 'study-alex-school.turso.io';

const organizations = { organizations: [{ slug: 'school' }] };

const created = { Name: databaseName, Hostname: hostname, group: 'default' };

const database = { database: { ...created, DbId: '0eb771dd-6910-11ee-8553-eaa7715aeaf2' } };

const platform = '/v1/organizations';

const databases = platform + '/school/databases';

const target = databases + '/' + databaseName;

const servers: Bun.Server<undefined>[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) void server.stop(true);
});

/** Answers the client's requests in order from a local platform over real HTTP. */
function platformApi(...responses: Response[]) {
  const requests: { method: string; path: string; authorization: string | null; body: string }[] =
    [];
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      requests.push({
        method: request.method,
        path: new URL(request.url).pathname,
        authorization: request.headers.get('authorization'),
        body: await request.text()
      });

      return responses.shift() ?? new Response('Unexpected request', { status: 418 });
    }
  });

  servers.push(server);

  const local = new TursoPlatform();

  local.client = (config) => createClient({ ...config, baseUrl: new URL('/v1/', server.url).href });

  return {
    requests,
    paths: () => requests.map(({ path }) => path),
    provision: (confirmedHostname?: string) =>
      new TursoProvisioningStrategy(local).provision('platform-key', 'Alex', confirmedHostname)
  };
}

const missing = () => Response.json({ error: 'database not found' }, { status: 404 });

test('creates a missing Study database and returns only database-scoped credentials', async () => {
  const api = platformApi(
    Response.json(organizations),
    missing(),
    Response.json({ database: created }),
    Response.json({ jwt: 'database-only' })
  );

  await expect(api.provision()).resolves.toStrictEqual({
    status: 'ready',
    hostname,
    url: 'turso://' + hostname,
    authToken: 'database-only'
  });

  expect(api.requests.map(({ method, path }) => [method, path])).toStrictEqual([
    ['GET', platform],
    ['GET', target],
    ['POST', databases],
    ['POST', target + '/auth/tokens']
  ]);
  expect(JSON.parse(api.requests[2]!.body)).toEqual({
    name: databaseName,
    group: 'default',
    use_tursodb: true
  });

  for (const { authorization } of api.requests) expect(authorization).toBe('Bearer platform-key');
});

test('requires confirmation of the exact existing host before minting credentials', async () => {
  const api = platformApi(Response.json(organizations), Response.json(database));

  await expect(api.provision()).resolves.toEqual({ status: 'confirmation_required', hostname });
  expect(api.requests).toHaveLength(2);

  const changed = platformApi(Response.json(organizations), Response.json(database));

  await expect(changed.provision('different.turso.io')).resolves.toEqual({
    status: 'confirmation_required',
    hostname
  });
  expect(changed.requests).toHaveLength(2);

  const confirmed = platformApi(
    Response.json(organizations),
    Response.json(database),
    Response.json({ jwt: 'existing' })
  );

  await expect(confirmed.provision(hostname)).resolves.toMatchObject({
    status: 'ready',
    authToken: 'existing'
  });
  expect(confirmed.paths()).toEqual([platform, target, target + '/auth/tokens']);
});

test('rejects legacy and unidentified engines before minting credentials', async () => {
  for (const found of [created, { ...created, DbId: '0eb771dd-6906-11ee-8553-eaa7715aeaf2' }]) {
    const api = platformApi(
      Response.json(organizations),
      Response.json({ database: found }),
      Response.json({ jwt: 'must-not-be-issued' })
    );

    await expect(api.provision(hostname)).rejects.toMatchObject({ kind: 'config' });
    expect(api.paths()).toEqual([platform, target]);
  }
});

test('does not recreate a missing confirmed database or claim a concurrent creation', async () => {
  const absent = platformApi(Response.json(organizations), missing());

  await expect(absent.provision(hostname)).rejects.toMatchObject({ kind: 'config' });
  expect(absent.requests).toHaveLength(2);
  const conflict = platformApi(
    Response.json(organizations),
    missing(),
    Response.json({ error: 'database already exists' }, { status: 409 })
  );

  await expect(conflict.provision()).rejects.toMatchObject({ kind: 'config' });
  expect(conflict.requests).toHaveLength(3);
});

test('refuses ambiguous organizations and untrusted database destinations', async () => {
  const ambiguous = platformApi(
    Response.json({ organizations: [{ slug: 'first' }, { slug: 'second' }] })
  );

  await expect(ambiguous.provision()).rejects.toMatchObject({ kind: 'config' });
  expect(ambiguous.requests).toHaveLength(1);

  for (const invalid of [
    { Hostname: 'example.org' },
    { Name: 'unrelated' },
    { group: 'another' },
    { database_type: 'libsql' }
  ]) {
    const api = platformApi(
      Response.json(organizations),
      Response.json({ database: { ...database.database, ...invalid } })
    );

    await expect(api.provision(hostname)).rejects.toMatchObject({ kind: 'config' });
    expect(api.requests).toHaveLength(2);
  }
});

test('does not expose failed platform responses or interpret errors as missing databases', async () => {
  const api = platformApi(
    Response.json(organizations),
    new Response('platform-key', { status: 503 })
  );

  await expect(api.provision()).rejects.toMatchObject({
    kind: 'transient',
    message: expect.not.stringContaining('platform-key')
  });
  expect(api.requests).toHaveLength(2);
});

test('rejects malformed or echoed platform credentials', async () => {
  for (const jwt of [undefined, '', 'platform-key']) {
    const api = platformApi(
      Response.json(organizations),
      Response.json(database),
      Response.json({ jwt })
    );

    await expect(api.provision(hostname)).rejects.toMatchObject({
      kind: 'config',
      message: expect.not.stringContaining('platform-key')
    });
  }
});
