import { Injectable } from '@nestjs/common';
import { createClient } from '@tursodatabase/api';
import type { TursoClientError, TursoConfig } from '@tursodatabase/api';
import { z } from 'zod';

import {
  DatabaseProvider,
  DatabaseProvisioningStrategy
} from './database-provisioning.strategy.ts';

/** Calls the Turso Platform API; tests point `baseUrl` at a local platform. */
@Injectable()
export class TursoPlatform {
  baseUrl = 'https://api.turso.tech/v1/';

  client(config: Omit<TursoConfig, 'baseUrl'>) {
    return createClient({ ...config, baseUrl: this.baseUrl });
  }

  /** The API answers with a bare array; `organizations.list()` expects `{ organizations }` and reads none. */
  async organizations(token: string): Promise<unknown> {
    const response = await fetch(new URL('organizations', this.baseUrl), {
      headers: { authorization: `Bearer ${token}` }
    });

    return response.ok ? response.json() : Promise.reject(response);
  }

  /** Where a library replicates with the database served at `hostname`. */
  syncUrl(hostname: string): string {
    return `turso://${hostname}`;
  }
}

/** Study databases live in the account's personal organization. */
const personal = z
  .array(z.object({ slug: z.string().regex(/^[a-z0-9-]+$/), type: z.string() }))
  .transform((organizations) => organizations.find(({ type }) => type === 'personal')?.slug)
  .pipe(z.string());

const created = z.object({
  name: z.string(),
  hostname: z.string().regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.turso\.io$/)
});

// Turso CLI identifies the Turso engine by byte 5 of the database UUID.
const existing = created.extend({
  id: z.guid().refine((id) => id.slice(11, 13) === '10'),
  group: z.literal('default').optional(),
  database_type: z.literal('tursodb').optional()
});

const token = z.object({ jwt: z.string().regex(/^\S+$/) }).transform(({ jwt }) => jwt);

@DatabaseProvider('turso')
@Injectable()
export class TursoProvisioningStrategy extends DatabaseProvisioningStrategy {
  protected override readonly schemas = { existing, created, token };

  constructor(private readonly platform: TursoPlatform) {
    super();
  }

  protected override async connect(platformKey: string) {
    const organizations = await this.call(() => this.platform.organizations(platformKey));
    const slug = this.parse(personal, organizations);
    const { databases } = this.platform.client({ token: platformKey, org: slug });

    return {
      lookup: (name: string) => databases.get(name),
      create: (name: string) => databases.create(name, { group: 'default', useTursoDb: true }),
      token: (name: string) => databases.createToken(name)
    };
  }

  /**
   * The client reports JSON error bodies as `TursoClientError` and other error bodies by message.
   * The package declares that class without exporting it at runtime, so it is recognized by name.
   * A failed organization listing rejects with its response.
   */
  protected override statusOf(error: unknown) {
    if (error instanceof Response) return error.status;

    if (error instanceof Error && error.name === 'TursoClientError')
      return (error as TursoClientError).status;

    const status = error instanceof Error && /Status (\d{3})$/.exec(error.message)?.[1];

    return status ? Number(status) : undefined;
  }

  protected override url(hostname: string) {
    return this.platform.syncUrl(hostname);
  }
}
