import { Injectable } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseProvisioningService } from './database-provisioning.service.ts';
import {
  DatabaseProvider,
  DatabaseProvisioningStrategy
} from './strategies/database-provisioning.strategy.ts';
import type { DatabaseProviderKind } from './strategies/database-provisioning.strategy.ts';

class ExampleProvider extends DatabaseProvisioningStrategy {
  protected override async target() {
    return {
      name: 'study-alex' as const,
      lookup: async () => undefined,
      create: async () => 'new.example',
      credentials: async (hostname: string) => ({ url: 'https://' + hostname, authToken: 'scoped' })
    };
  }
}

@DatabaseProvider('turso')
@Injectable()
class First extends ExampleProvider {}

@DatabaseProvider('turso')
@Injectable()
class Second extends ExampleProvider {}

@DatabaseProvider('turso')
@Injectable()
class NotAStrategy {}

async function serviceWith(...providers: (new () => object)[]) {
  const module = await Test.createTestingModule({
    imports: [DiscoveryModule],
    providers: [...providers, DatabaseProvisioningService]
  }).compile();

  module.useLogger(false);
  await module.init();

  return { module, service: module.get(DatabaseProvisioningService) };
}

test('provisions through the strategy registered for the requested provider', async () => {
  const { module, service } = await serviceWith(First);

  await expect(service.provision('turso', 'key', { database: 'study-alex' })).resolves.toEqual({
    status: 'ready',
    database: 'study-alex',
    hostname: 'new.example',
    url: 'https://new.example',
    authToken: 'scoped'
  });
  await module.close();
});

test('an unregistered provider is rejected as invalid input', async () => {
  const { module, service } = await serviceWith();

  expect(() => service.provision('turso', 'key', { database: 'study-alex' })).toThrow(
    expect.objectContaining({ kind: 'invalid_input' })
  );
  expect(() =>
    service.provision('unknown' as DatabaseProviderKind, 'key', { database: 'study-alex' })
  ).toThrow(expect.objectContaining({ kind: 'invalid_input' }));
  await module.close();
});

test('startup fails when two strategies claim one provider or a claim is not a strategy', async () => {
  await expect(serviceWith(First, Second)).rejects.toMatchObject({ kind: 'internal' });
  await expect(serviceWith(NotAStrategy)).rejects.toMatchObject({ kind: 'internal' });
});
