import { DiscoveryService } from '@nestjs/core';
import type { z } from 'zod';

import type { databaseNameSchema } from '../entities/app-settings.entity.ts';
import * as featureErrors from '../errors.ts';

export interface ProvisioningRequest {
  database: z.infer<typeof databaseNameSchema>;
  confirmedHostname?: string;
  recoverLegacyName?: boolean;
}

interface DatabaseTarget {
  name: ProvisioningRequest['database'];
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
  protected abstract target(
    platformKey: string,
    request: ProvisioningRequest
  ): Promise<DatabaseTarget>;

  async provision(platformKey: string, request: ProvisioningRequest) {
    const { confirmedHostname } = request;
    const database = await this.target(platformKey, request);
    const existing = await database.lookup();

    if (existing !== undefined && existing !== confirmedHostname)
      return { status: 'confirmation_required', hostname: existing } as const;

    // Confirmation authorizes reuse only. Never replace a database that disappeared.
    if (existing === undefined && confirmedHostname !== undefined)
      throw featureErrors.invalidConfiguration('The confirmed database no longer exists');

    const hostname = existing ?? (await database.create());
    const { url, authToken } = await database.credentials(hostname);

    return { status: 'ready', database: database.name, hostname, url, authToken } as const;
  }
}
