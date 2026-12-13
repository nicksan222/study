import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { HttpFetch } from '#core/http/http-fetch.service';

import { tursoHostname } from '../dto/connect-turso.dto.ts';
import { databaseNameSchema } from '../entities/app-settings.entity.ts';
import * as featureErrors from '../errors.ts';
import type { ProvisioningRequest } from './database-provisioning.strategy.ts';
import {
  DatabaseProvider,
  DatabaseProvisioningStrategy
} from './database-provisioning.strategy.ts';

const platform = 'https://api.turso.tech/v1/organizations';

const organizations = z.array(z.object({ slug: z.string().regex(/^[a-z0-9-]+$/) }));

// The OpenAPI schema lists an array, while the platform client unwraps an organizations field.
const account = z.union([
  organizations,
  z.object({ organizations }).transform((value) => value.organizations)
]);

const database = z.object({
  database: z.object({
    Name: z.string(),
    Hostname: tursoHostname,
    DbId: z.guid().optional(),
    dbId: z.guid().optional(),
    group: z.literal('default').optional(),
    database_type: z.literal('tursodb').optional()
  })
});

const credentials = z.object({ jwt: z.string().regex(/^\S+$/) });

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
  constructor(private readonly http: HttpFetch) {
    super();
  }

  protected override async target(platformKey: string, input: ProvisioningRequest) {
    if (!/^\S+$/.test(platformKey))
      throw featureErrors.invalidInput('Invalid Turso database name or platform key');

    const request = this.platformRequest(platformKey);
    const memberships = await this.read(await request(platform), account);
    const [organization] = memberships;

    if (!organization || memberships.length !== 1)
      throw featureErrors.invalidConfiguration('A single Turso organization is required');

    const name = nameForTarget(input, organization.slug);
    const collection = `${platform}/${organization.slug}/databases`;
    const target = `${collection}/${name}`;

    return {
      name,
      lookup: async () => {
        const response = await request(target);

        if (response.status === 404) {
          await response.body?.cancel();

          return undefined;
        }

        const found = await this.readDatabase(response, name);

        // Turso CLI identifies the Turso engine by byte 5 of the database UUID.
        if ((found.DbId ?? found.dbId)?.slice(11, 13) !== '10')
          throw featureErrors.invalidConfiguration('This database does not use the Turso engine');

        return found.Hostname;
      },

      create: async () => {
        const body = JSON.stringify({ name, group: 'default', use_tursodb: true });
        const created = await this.readDatabase(await request(collection, 'POST', body), name);

        return created.Hostname;
      },

      credentials: async (hostname: string) => {
        const response = await request(target + '/auth/tokens', 'POST');
        const { jwt } = await this.read(response, credentials);

        if (jwt === platformKey)
          throw featureErrors.invalidConfiguration('Unexpected Turso credentials');

        return { url: `turso://${hostname}`, authToken: jwt };
      }
    };
  }

  private async readDatabase(response: Response, name: string) {
    const { database: found } = await this.read(response, database);

    if (found.Name !== name) throw featureErrors.invalidConfiguration('Unexpected Turso database');

    return found;
  }

  private async read<S extends z.ZodType>(response: Response, schema: S): Promise<z.output<S>> {
    if (!response.ok) {
      await response.body?.cancel();

      if (response.status === 429 || response.status >= 500)
        throw featureErrors.temporarilyUnavailable('Turso platform unavailable');

      throw featureErrors.invalidConfiguration('Turso platform request rejected');
    }

    const parsed = schema.safeParse(await response.json().catch(() => undefined));

    if (!parsed.success)
      throw featureErrors.invalidConfiguration('Unexpected Turso platform response');

    return parsed.data;
  }

  private platformRequest(platformKey: string) {
    return (url: string, method: 'GET' | 'POST' = 'GET', body?: string) =>
      this.http
        .fetch(url, {
          method,
          body,
          headers: {
            authorization: `Bearer ${platformKey}`,
            ...(body ? { 'content-type': 'application/json' } : {})
          },
          signal: AbortSignal.timeout(15000),
          redirect: 'error',
          credentials: 'omit',
          cache: 'no-store'
        })
        .catch(() => {
          throw featureErrors.temporarilyUnavailable('Turso platform unavailable');
        });
  }
}
