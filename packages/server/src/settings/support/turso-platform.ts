import { z } from 'zod';

import type { Fetch } from '#core/http/http-fetch.service';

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

export async function tursoDatabase(send: Fetch, platformKey: string, name: string) {
  const request = platformRequest(platformKey, send);
  const memberships = await read(await request(platform), account);
  const [organization] = memberships;

  if (!organization || memberships.length !== 1)
    throw featureErrors.invalidConfiguration('A single Turso organization is required');

  const collection = `${platform}/${organization.slug}/databases`;
  const target = `${collection}/${name}`;

  async function readDatabase(response: Response) {
    const { database: found } = await read(response, database);

    if (found.Name !== name) throw featureErrors.invalidConfiguration('Unexpected Turso database');

    return { hostname: found.Hostname, id: found.DbId ?? found.dbId };
  }

  return {
    async lookup() {
      const response = await request(target);

      if (response.status !== 404) return readDatabase(response);

      await response.body?.cancel();

      return undefined;
    },

    async create() {
      const body = JSON.stringify({ name, group: 'default', use_tursodb: true });

      return readDatabase(await request(collection, 'POST', body));
    },

    async issueToken() {
      const response = await request(target + '/auth/tokens', 'POST');
      const { jwt } = await read(response, credentials);

      if (jwt === platformKey)
        throw featureErrors.invalidConfiguration('Unexpected Turso credentials');

      return jwt;
    }
  };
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
