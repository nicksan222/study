import { DiscoveryService } from '@nestjs/core';
import type { z } from 'zod';

import type { databaseNameSchema } from '../entities/app-settings.entity.ts';
import * as featureErrors from '../errors.ts';

export interface ProvisioningRequest {
  database: z.infer<typeof databaseNameSchema>;
  confirmedHostname?: string;
  recoverLegacyName?: boolean;
}

/** One provider database as the provider's schemas report it. */
interface FoundDatabase {
  name: string;
  hostname: string;
}

/** Raw platform calls for one account; the strategy validates and classifies every answer. */
export interface DatabasePlatform {
  /** The database this account provisions for a request, recovering a legacy name when asked. */
  name(request: ProvisioningRequest): ProvisioningRequest['database'];
  /** Rejects with a 404 failure when the database does not exist. */
  lookup(name: string): Promise<unknown>;
  create(name: string): Promise<unknown>;
  token(name: string): Promise<unknown>;
}

export type DatabaseProviderKind = 'turso';

/**
 * Registers a strategy for one database provider. `DatabaseProvisioningService` discovers it at
 * bootstrap, so adding a provider needs no change to the selection code.
 */
export const DatabaseProvider = DiscoveryService.createDecorator<DatabaseProviderKind>();

const timeoutMs = 15000;

/**
 * Owns every provisioning rule that does not depend on the provider: when to create, reuse or ask
 * for confirmation, platform call deadlines, failure classification, response validation and
 * credential scoping. A provider supplies its platform calls, response schemas and URL scheme.
 */
export abstract class DatabaseProvisioningStrategy {
  protected abstract readonly schemas: {
    existing: z.ZodType<FoundDatabase>;
    created: z.ZodType<FoundDatabase>;
    token: z.ZodType<string>;
  };

  /** Connects to the account the platform key belongs to. */
  protected abstract connect(platformKey: string): Promise<DatabasePlatform>;

  /** Reads the HTTP status of a rejected platform call; undefined when no response arrived. */
  protected abstract statusOf(error: unknown): number | undefined;

  protected abstract url(hostname: string): string;

  async provision(platformKey: string, request: ProvisioningRequest) {
    if (!/^\S+$/.test(platformKey))
      throw featureErrors.invalidInput('Invalid database name or platform key');

    const { confirmedHostname } = request;
    const platform = await this.connect(platformKey);
    const name = platform.name(request);
    const found = await this.call(() => platform.lookup(name), { missing: true });
    const existing =
      found === undefined ? undefined : this.database(this.schemas.existing, found, name);

    if (existing !== undefined && existing !== confirmedHostname)
      return { status: 'confirmation_required', hostname: existing } as const;

    // Confirmation authorizes reuse only. Never replace a database that disappeared.
    if (existing === undefined && confirmedHostname !== undefined)
      throw featureErrors.invalidConfiguration('The confirmed database no longer exists');

    const hostname =
      existing ??
      this.database(this.schemas.created, await this.call(() => platform.create(name)), name);
    const authToken = this.parse(this.schemas.token, await this.call(() => platform.token(name)));

    if (authToken === platformKey)
      throw featureErrors.invalidConfiguration('Unexpected database credentials');

    return {
      status: 'ready',
      database: name,
      hostname,
      url: this.url(hostname),
      authToken
    } as const;
  }

  protected parse<T>(schema: z.ZodType<T>, value: unknown): T {
    const parsed = schema.safeParse(value);

    if (!parsed.success)
      throw featureErrors.invalidConfiguration('Unexpected database platform response');

    return parsed.data;
  }

  /**
   * Runs one platform call and classifies its failure without exposing platform text. A 404 means a
   * missing database only where the caller allows it; every other rejection stops provisioning.
   */
  protected async call<T>(request: () => Promise<T>): Promise<T>;

  protected async call<T>(
    request: () => Promise<T>,
    options: { missing: true }
  ): Promise<T | undefined>;

  protected async call<T>(request: () => Promise<T>, options?: { missing: true }) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Platform clients need not accept an abort signal, so a stalled call is abandoned.
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new DOMException('Timed out', 'TimeoutError')), timeoutMs);
    });

    try {
      return await Promise.race([request(), timeout]);
    } catch (error) {
      const status = this.statusOf(error);

      if (status === 404 && options?.missing) return undefined;

      if (status === undefined ? !(error instanceof SyntaxError) : status === 429 || status >= 500)
        throw featureErrors.temporarilyUnavailable('Database platform unavailable');

      throw featureErrors.invalidConfiguration(
        status === undefined
          ? 'Unexpected database platform response'
          : 'Database platform request rejected'
      );
    } finally {
      clearTimeout(timer);
    }
  }

  /** The hostname of a reported database, provided it is the one that was asked for. */
  private database(schema: z.ZodType<FoundDatabase>, value: unknown, name: string) {
    const found = this.parse(schema, value);

    if (found.name !== name) throw featureErrors.invalidConfiguration('Unexpected database');

    return found.hostname;
  }
}
