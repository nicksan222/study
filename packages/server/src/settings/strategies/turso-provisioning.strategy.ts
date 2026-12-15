import { Injectable } from '@nestjs/common';
import { createClient } from '@tursodatabase/api';
import type { TursoClientError, TursoConfig } from '@tursodatabase/api';
import { z } from 'zod';

import { tursoHostname } from '../dto/connect-turso.dto.ts';
import { databaseNameSchema } from '../entities/app-settings.entity.ts';
import * as featureErrors from '../errors.ts';
import type { ProvisioningRequest } from './database-provisioning.strategy.ts';
import {
  DatabaseProvider,
  DatabaseProvisioningStrategy
} from './database-provisioning.strategy.ts';

/** Builds Turso Platform API clients; tests point them at a local platform. */
@Injectable()
export class TursoPlatform {
  client(config: Omit<TursoConfig, 'baseUrl'>) {
    return createClient(config);
  }
}

const organization = z.object({ slug: z.string().regex(/^[a-z0-9-]+$/) });

const created = z.object({
  name: z.string(),
  hostname: tursoHostname
});

// Turso CLI identifies the Turso engine by byte 5 of the database UUID.
const existing = created.extend({
  id: z.guid().refine((id) => id.slice(11, 13) === '10'),
  group: z.literal('default').optional(),
  database_type: z.literal('tursodb').optional()
});

const token = z.object({ jwt: z.string().regex(/^\S+$/) }).transform(({ jwt }) => jwt);

function nameForTarget(target: ProvisioningRequest, organization: string) {
  const suffix = `-${organization}.turso.io`;
  const hostname = target.confirmedHostname;

  if (!target.recoverLegacyName || !hostname?.endsWith(suffix)) return target.database;

  // Old device records kept only the hostname. The platform's standard hostname
  // includes the database name. The lookup must still confirm the exact host.
  const previous = databaseNameSchema.safeParse(hostname.slice(0, -suffix.length));

  return previous.success ? previous.data : target.database;
}

@DatabaseProvider('turso')
@Injectable()
export class TursoProvisioningStrategy extends DatabaseProvisioningStrategy {
  protected override readonly schemas = { existing, created, token };

  constructor(private readonly platform: TursoPlatform) {
    super();
  }

  protected override async connect(platformKey: string) {
    // Memberships are account-wide; the client only needs some slug to be constructed.
    const account = this.platform.client({ token: platformKey, org: 'memberships' });
    const memberships = await this.call(() => account.organizations.list());
    const [membership] = memberships;

    if (!membership || memberships.length !== 1)
      throw featureErrors.invalidConfiguration('A single Turso organization is required');

    const { slug } = this.parse(organization, membership);
    const { databases } = this.platform.client({ token: platformKey, org: slug });

    return {
      name: (request: ProvisioningRequest) => nameForTarget(request, slug),
      lookup: (name: string) => databases.get(name),
      create: (name: string) => databases.create(name, { group: 'default', useTursoDb: true }),
      token: (name: string) => databases.createToken(name)
    };
  }

  /**
   * The client reports JSON error bodies as `TursoClientError` and other error bodies by message.
   * The package declares that class without exporting it at runtime, so it is recognized by name.
   */
  protected override statusOf(error: unknown) {
    if (error instanceof Error && error.name === 'TursoClientError')
      return (error as TursoClientError).status;

    const status = error instanceof Error && /Status (\d{3})$/.exec(error.message)?.[1];

    return status ? Number(status) : undefined;
  }

  protected override url(hostname: string) {
    return `turso://${hostname}`;
  }
}
