import { Injectable } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';

import * as featureErrors from './errors.ts';
import {
  DatabaseProvider,
  DatabaseProvisioningStrategy
} from './strategies/database-provisioning.strategy.ts';
import type {
  DatabaseProviderKind,
  ProvisioningRequest
} from './strategies/database-provisioning.strategy.ts';

/** Decides which discovered `@DatabaseProvider()` strategy provisions a user's database. */
@Injectable()
export class DatabaseProvisioningService implements OnApplicationBootstrap {
  private strategies = new Map<DatabaseProviderKind, DatabaseProvisioningStrategy>();

  constructor(private readonly discovery: DiscoveryService) {}

  onApplicationBootstrap(): void {
    const strategies = new Map<DatabaseProviderKind, DatabaseProvisioningStrategy>();

    for (const wrapper of this.discovery.getProviders({ metadataKey: DatabaseProvider.KEY })) {
      const kind = this.discovery.getMetadataByDecorator(DatabaseProvider, wrapper);
      const instance: unknown = wrapper.instance;

      if (!kind || !(instance instanceof DatabaseProvisioningStrategy))
        throw featureErrors.invalidDatabaseProvider(`${wrapper.name} is not a database provider`);

      if (strategies.has(kind))
        throw featureErrors.invalidDatabaseProvider(`More than one database provider for ${kind}`);

      strategies.set(kind, instance);
    }

    this.strategies = strategies;
  }

  provision(kind: DatabaseProviderKind, platformKey: string, request: ProvisioningRequest) {
    const strategy = this.strategies.get(kind);

    if (!strategy) throw featureErrors.invalidInput('Unsupported database provider');

    return strategy.provision(platformKey, request);
  }
}
