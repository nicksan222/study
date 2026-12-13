import { expect, test } from 'vite-plus/test';

import type { Fetch } from '#core/http/http-fetch.service';

import { TursoProvisioningStrategy } from './turso-provisioning.strategy.ts';

const databaseName = 'study-alex';

const hostname = 'study-alex-school.turso.io';

const organizations = { organizations: [{ slug: 'school' }] };

const created = { Name: databaseName, Hostname: hostname, group: 'default' };

const database = { database: { ...created, DbId: '0eb771dd-6910-11ee-8553-eaa7715aeaf2' } };

const platform = 'https://api.turso.tech/v1/organizations';

const databases = platform + '/school/databases';

const target = databases + '/' + databaseName;

function platformApi(...responses: Response[]) {
  const requests: Request[] = [];
  const send: Fetch = async (input, init) => {
    requests.push(new Request(input, init));

    const response = responses.shift();

    if (!response) throw new Error('Unexpected request');

    return response;
  };

  return {
    requests,
    send,
    provision: (confirmedHostname?: string) =>
      new TursoProvisioningStrategy({ fetch: send }).provision('platform-key', {
        database: databaseName,
        confirmedHostname
      })
  };
}

test('creates a missing Study database and returns only database-scoped credentials', async () => {
  const api = platformApi(
    Response.json(organizations),
    new Response(null, { status: 404 }),
    Response.json({ database: created }),
    Response.json({ jwt: 'database-only' })
  );

  await expect(api.provision()).resolves.toStrictEqual({
    status: 'ready',
    database: databaseName,
    hostname,
    url: 'turso://' + hostname,
    authToken: 'database-only'
  });

  expect(api.requests.map(({ method, url }) => [method, url])).toStrictEqual([
    ['GET', platform],
    ['GET', target],
    ['POST', databases],
    ['POST', target + '/auth/tokens']
  ]);
  expect(await api.requests[2]!.json()).toEqual({
    name: databaseName,
    group: 'default',
    use_tursodb: true
  });

  for (const request of api.requests) {
    expect(request.redirect).toBe('error');
    expect(request.headers.get('authorization')).toBe('Bearer platform-key');
  }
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
    Response.json(organizations.organizations),
    Response.json({ database: { ...created, dbId: database.database.DbId } }),
    Response.json({ jwt: 'existing' })
  );

  await expect(confirmed.provision(hostname)).resolves.toMatchObject({
    status: 'ready',
    authToken: 'existing'
  });
  expect(confirmed.requests.map((request) => request.url)).toEqual([
    platform,
    target,
    target + '/auth/tokens'
  ]);
});

test('rejects legacy and unidentified engines before minting credentials', async () => {
  for (const found of [created, { ...created, DbId: '0eb771dd-6906-11ee-8553-eaa7715aeaf2' }]) {
    const api = platformApi(
      Response.json(organizations),
      Response.json({ database: found }),
      Response.json({ jwt: 'must-not-be-issued' })
    );

    await expect(api.provision(hostname)).rejects.toMatchObject({ kind: 'config' });
    expect(api.requests.map(({ url }) => url)).toEqual([platform, target]);
  }
});

test('does not recreate a missing confirmed database or claim a concurrent creation', async () => {
  const missing = platformApi(Response.json(organizations), new Response(null, { status: 404 }));

  await expect(missing.provision(hostname)).rejects.toMatchObject({ kind: 'config' });
  expect(missing.requests).toHaveLength(2);
  const conflict = platformApi(
    Response.json(organizations),
    new Response(null, { status: 404 }),
    new Response(null, { status: 409 })
  );

  await expect(conflict.provision()).rejects.toMatchObject({ kind: 'config' });
  expect(conflict.requests).toHaveLength(3);
});

test('recovers the original name from a legacy pinned hostname', async () => {
  const api = platformApi(
    Response.json(organizations),
    Response.json(database),
    Response.json({ jwt: 'existing' })
  );

  await expect(
    new TursoProvisioningStrategy({ fetch: api.send }).provision('platform-key', {
      database: 'study-robin',
      confirmedHostname: hostname,
      recoverLegacyName: true
    })
  ).resolves.toMatchObject({ status: 'ready', database: databaseName, hostname });
  expect(api.requests[1]?.url).toBe(target);
});

test('refuses ambiguous organizations and untrusted database destinations', async () => {
  const ambiguous = platformApi(Response.json([{ slug: 'first' }, { slug: 'second' }]));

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
