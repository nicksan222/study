import { expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { DatabaseProvisioningStrategy } from './database-provisioning.strategy.ts';
import type { DatabasePlatform, ProvisioningRequest } from './database-provisioning.strategy.ts';

class Rejected extends Error {
  constructor(readonly status?: number) {
    super('platform-key');
  }
}

const found = (hostname: string, name = 'study-alex') => ({ name, hostname });

/** An in-memory provider whose platform answers the given calls. */
class ExampleProvider extends DatabaseProvisioningStrategy {
  protected override readonly schemas = {
    existing: z.object({ name: z.string(), hostname: z.string() }),
    created: z.object({ name: z.string(), hostname: z.string() }),
    token: z.string()
  };

  constructor(private readonly platform: Partial<DatabasePlatform>) {
    super();
  }

  protected override async connect() {
    return {
      name: (request: ProvisioningRequest) => request.database,
      lookup: () => Promise.reject(new Rejected(404)),
      create: async () => found('new.example'),
      token: async () => 'scoped',
      ...this.platform
    };
  }

  protected override statusOf(error: unknown) {
    return error instanceof Rejected ? error.status : undefined;
  }

  protected override url(hostname: string) {
    return 'https://' + hostname;
  }
}

test('confirmation applies only to the exact database the user saw', async () => {
  const provider = new ExampleProvider({ lookup: async () => found('current.example') });

  await expect(
    provider.provision('key', { database: 'study-alex', confirmedHostname: 'old.example' })
  ).resolves.toEqual({
    status: 'confirmation_required',
    hostname: 'current.example'
  });
  await expect(
    provider.provision('key', { database: 'study-alex', confirmedHostname: 'current.example' })
  ).resolves.toEqual({
    status: 'ready',
    database: 'study-alex',
    hostname: 'current.example',
    url: 'https://current.example',
    authToken: 'scoped'
  });
});

test('a missing database is created, but a missing confirmed database is never replaced', async () => {
  const provider = new ExampleProvider({});

  await expect(provider.provision('key', { database: 'study-alex' })).resolves.toMatchObject({
    status: 'ready',
    hostname: 'new.example'
  });
  await expect(
    provider.provision('key', { database: 'study-alex', confirmedHostname: 'old.example' })
  ).rejects.toMatchObject({
    kind: 'config'
  });
});

test('platform failures are classified without exposing their text', async () => {
  for (const [failure, kind] of [
    [new Rejected(429), 'transient'],
    [new Rejected(503), 'transient'],
    [new Rejected(), 'transient'],
    [new Rejected(409), 'config'],
    [new SyntaxError('platform-key'), 'config']
  ] as const) {
    const provider = new ExampleProvider({ create: () => Promise.reject(failure) });

    await expect(provider.provision('key', { database: 'study-alex' })).rejects.toMatchObject({
      kind,
      message: expect.not.stringContaining('platform-key')
    });
  }
});

test('only the requested database with scoped credentials is accepted', async () => {
  for (const platform of [
    { lookup: async () => found('other.example', 'study-sam') },
    { create: async () => found('new.example', 'study-sam') },
    { create: async () => ({ hostname: 'new.example' }) },
    { token: async () => 'key' },
    { token: async () => undefined }
  ]) {
    await expect(
      new ExampleProvider(platform).provision('key', { database: 'study-alex' })
    ).rejects.toMatchObject({
      kind: 'config'
    });
  }

  await expect(
    new ExampleProvider({}).provision('a key', { database: 'study-alex' })
  ).rejects.toMatchObject({
    kind: 'invalid_input'
  });
});
