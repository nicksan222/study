import { Injectable } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { DatabaseProvisioningService } from './database-provisioning.service.ts';
import {
  DatabaseProvider,
  DatabaseProvisioningStrategy
} from './strategies/database-provisioning.strategy.ts';
import type { DatabaseProviderKind } from './strategies/database-provisioning.strategy.ts';

class ExampleProvider extends DatabaseProvisioningStrategy {
  protected override readonly schemas = {
    existing: z.object({ name: z.string(), hostname: z.string() }),
    created: z.object({ name: z.string(), hostname: z.string() }),
    token: z.string()
  };

  protected override async connect() {
    return {
      name: () => 'study-alex' as const,
      lookup: () => Promise.reject(new Error('missing')),
      create: async () => ({ name: 'study-alex', hostname: 'new.example' }),
      token: async () => 'scoped'
    };
  }

  protected override statusOf() {
    return 404;
  }

  protected override url(hostname: string) {
    return 'https://' + hostname;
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
