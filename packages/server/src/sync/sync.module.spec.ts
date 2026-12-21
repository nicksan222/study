import { MODULE_METADATA } from '@nestjs/common/constants';
import { expect, test } from 'vite-plus/test';

import { releaseVariables } from '#core/config/bun';

import { SyncProvider } from './strategies/sync-provider.strategy.ts';
import { SyncModule } from './sync.module.ts';

test('a desktop release carries the client variables of every registered provider', () => {
  const providers = (Reflect.getMetadata(MODULE_METADATA.PROVIDERS, SyncModule) as unknown[])
    .filter((type) => typeof type === 'function' && type.prototype instanceof SyncProvider)
    .map((type) => new (type as new () => SyncProvider)());

  expect(providers.length).toBeGreaterThan(0);

  for (const { clientIdVariable, clientSecretVariable } of providers)
    for (const variable of [clientIdVariable, clientSecretVariable])
      if (variable !== undefined) expect(releaseVariables).toContain(variable);
});
