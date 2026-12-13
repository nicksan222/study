import { expect, test } from 'vite-plus/test';

import { DatabaseProvisioningStrategy } from './database-provisioning.strategy.ts';

class ExampleProvider extends DatabaseProvisioningStrategy {
  constructor(private readonly existing?: string) {
    super();
  }

  protected override async target() {
    return {
      name: 'study-alex' as const,
      lookup: async () => this.existing,
      create: async () => 'new.example',
      credentials: async (hostname: string) => ({ url: 'https://' + hostname, authToken: 'scoped' })
    };
  }
}

test('confirmation applies only to the exact database the user saw', async () => {
  const provider = new ExampleProvider('current.example');

  await expect(
    provider.provision('key', { database: 'study-alex', confirmedHostname: 'old.example' })
  ).resolves.toEqual({
    status: 'confirmation_required',
    hostname: 'current.example'
  });
  await expect(
    provider.provision('key', { database: 'study-alex', confirmedHostname: 'current.example' })
  ).resolves.toMatchObject({
    status: 'ready',
    url: 'https://current.example',
    authToken: 'scoped'
  });
});

test('a missing confirmed database is never silently replaced', async () => {
  await expect(
    new ExampleProvider().provision('key', {
      database: 'study-alex',
      confirmedHostname: 'old.example'
    })
  ).rejects.toMatchObject({
    kind: 'config'
  });
});
