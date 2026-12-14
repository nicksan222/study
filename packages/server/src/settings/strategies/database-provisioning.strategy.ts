import { DiscoveryService } from '@nestjs/core';

import { databaseNameFor } from '../entities/app-settings.entity.ts';
import * as featureErrors from '../errors.ts';

interface DatabaseTarget {
  lookup(): Promise<string | undefined>;
  create(): Promise<string>;
  credentials(hostname: string): Promise<{ url: string; authToken: string }>;
}

export type DatabaseProviderKind = 'turso';

/**
 * Registers a strategy for one database provider. `DatabaseProvisioningService` discovers it at
 * bootstrap, so adding a provider needs no change to the selection code.
 */
export const DatabaseProvider = DiscoveryService.createDecorator<DatabaseProviderKind>();

export abstract class DatabaseProvisioningStrategy {
  protected abstract target(platformKey: string, name: string): Promise<DatabaseTarget>;

  async provision(platformKey: string, username: string, confirmedHostname?: string) {
    const database = await this.target(platformKey, databaseNameFor(username));
    const existing = await database.lookup();

    if (existing !== undefined && existing !== confirmedHostname)
      return { status: 'confirmation_required', hostname: existing } as const;

    // Confirmation authorizes reuse only. Never replace a database that disappeared.
    if (existing === undefined && confirmedHostname !== undefined)
      throw featureErrors.invalidConfiguration('The confirmed database no longer exists');

    const hostname = existing ?? (await database.create());
    const { url, authToken } = await database.credentials(hostname);

    return { status: 'ready', hostname, url, authToken } as const;
  }
}
