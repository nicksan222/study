import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { HttpFetch } from '#core/http/http-fetch.service';
import type { Fetch } from '#core/http/http-fetch.service';

import { databaseNameFor } from '../entities/app-settings.entity.ts';
import * as featureErrors from '../errors.ts';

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
    Hostname: z.string().regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.turso\.io$/),
    DbId: z.guid().optional(),
    dbId: z.guid().optional(),
    group: z.literal('default').optional(),
    database_type: z.literal('tursodb').optional()
  })
});

const credentials = z.object({ jwt: z.string().regex(/^\S+$/) });

function verifyEngine({ DbId, dbId }: z.output<typeof database>['database'], created: boolean) {
  // The Platform API documents DbId and Turso's CLI reads dbId. The CLI identifies
  // the Turso engine by byte 5 of that UUID, which is 0x10 for Turso databases.
  if (!created && (DbId ?? dbId)?.slice(11, 13) !== '10')
    throw featureErrors.invalidConfiguration('This database does not use the Turso engine');
}

async function read<S extends z.ZodType>(response: Response, schema: S): Promise<z.output<S>> {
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

@Injectable()
export class TursoProvisioning {
  constructor(private readonly http: HttpFetch) {}

  /** The platform key is used only here. A matching name alone never authorizes reuse. */
  async provision(platformKey: string, username: string, confirmedHostname?: string) {
    const databaseName = databaseNameFor(username);

    if (!/^\S+$/.test(platformKey))
      throw featureErrors.invalidInput('Invalid Turso database name or platform key');

    const request = platformRequest(platformKey, this.http.fetch);
    const memberships = await read(await request(platform), account);

    if (memberships.length !== 1)
      throw featureErrors.invalidConfiguration('A single Turso organization is required');

    const collection = `${platform}/${memberships[0]!.slug}/databases`;
    const target = `${collection}/${databaseName}`;
    const lookup = await request(target);
    const missing = lookup.status === 404 && confirmedHostname === undefined;

    if (missing) await lookup.body?.cancel();

    const response = missing
      ? await request(
          collection,
          'POST',
          JSON.stringify({ name: databaseName, group: 'default', use_tursodb: true })
        )
      : lookup;
    const { database: found } = await read(response, database);
    const { Name, Hostname: hostname } = found;

    if (Name !== databaseName)
      throw featureErrors.invalidConfiguration('Unexpected Turso database');

    verifyEngine(found, missing);

    if (!missing && hostname !== confirmedHostname)
      return { status: 'confirmation_required', hostname } as const;

    const { jwt: authToken } = await read(
      await request(target + '/auth/tokens', 'POST'),
      credentials
    );

    if (authToken === platformKey)
      throw featureErrors.invalidConfiguration('Unexpected Turso credentials');

    return { status: 'ready', url: `turso://${hostname}`, hostname, authToken } as const;
  }
}

function platformRequest(platformKey: string, send: Fetch) {
  return (url: string, method: 'GET' | 'POST' = 'GET', body?: string) =>
    send(url, {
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
    }).catch(() => {
      throw featureErrors.temporarilyUnavailable('Turso platform unavailable');
    });
}
