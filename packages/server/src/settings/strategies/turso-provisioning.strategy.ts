import { Injectable } from '@nestjs/common';
import { createClient } from '@tursodatabase/api';
import type { TursoClientError, TursoConfig } from '@tursodatabase/api';
import { z } from 'zod';

import * as featureErrors from '../errors.ts';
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

const timeoutMs = 15000;

const organization = z.object({ slug: z.string().regex(/^[a-z0-9-]+$/) });

const database = z.object({
  name: z.string(),
  hostname: z.string().regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.turso\.io$/)
});

// Turso CLI identifies the Turso engine by byte 5 of the database UUID.
const existing = database.extend({
  id: z.guid().refine((id) => id.slice(11, 13) === '10'),
  group: z.literal('default').optional(),
  database_type: z.literal('tursodb').optional()
});

const credentials = z.object({ jwt: z.string().regex(/^\S+$/) });

@DatabaseProvider('turso')
@Injectable()
export class TursoProvisioningStrategy extends DatabaseProvisioningStrategy {
  constructor(private readonly platform: TursoPlatform) {
    super();
  }

  protected override async target(platformKey: string, name: string) {
    if (!/^\S+$/.test(platformKey))
      throw featureErrors.invalidInput('Invalid Turso database name or platform key');

    // Memberships are account-wide; the client only needs some slug to be constructed.
    const account = this.platform.client({ token: platformKey, org: 'memberships' });
    const memberships = await call(() => account.organizations.list());
    const [membership] = memberships;

    if (!membership || memberships.length !== 1)
      throw featureErrors.invalidConfiguration('A single Turso organization is required');

    const { slug } = parse(organization, membership);
    const { databases } = this.platform.client({ token: platformKey, org: slug });

    return {
      lookup: async () => {
        const found = await call(() => databases.get(name), { missing: true });

        return found && named(parse(existing, found), name).hostname;
      },

      create: async () => {
        const created = await call(() =>
          databases.create(name, { group: 'default', useTursoDb: true })
        );

        return named(parse(database, created), name).hostname;
      },

      credentials: async (hostname: string) => {
        const { jwt } = parse(credentials, await call(() => databases.createToken(name)));

        if (jwt === platformKey)
          throw featureErrors.invalidConfiguration('Unexpected Turso credentials');

        return { url: `turso://${hostname}`, authToken: jwt };
      }
    };
  }
}

function named<T extends { name: string }>(found: T, name: string) {
  if (found.name !== name) throw featureErrors.invalidConfiguration('Unexpected Turso database');

  return found;
}

function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const parsed = schema.safeParse(value);

  if (!parsed.success)
    throw featureErrors.invalidConfiguration('Unexpected Turso platform response');

  return parsed.data;
}

/**
 * Runs one platform call and classifies its failure without exposing platform text. A 404 means a
 * missing database only where the caller allows it; every other rejection stops provisioning.
 */
async function call<T>(request: () => Promise<T>): Promise<T>;

async function call<T>(
  request: () => Promise<T>,
  options: { missing: true }
): Promise<T | undefined>;

async function call<T>(request: () => Promise<T>, options?: { missing: true }) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The client accepts no abort signal, so a stalled request is abandoned rather than cancelled.
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DOMException('Timed out', 'TimeoutError')), timeoutMs);
  });

  try {
    return await Promise.race([request(), timeout]);
  } catch (error) {
    const status = statusOf(error);

    if (status === 404 && options?.missing) return undefined;

    if (status === undefined ? !(error instanceof SyntaxError) : status === 429 || status >= 500)
      throw featureErrors.temporarilyUnavailable('Turso platform unavailable');

    throw featureErrors.invalidConfiguration(
      status === undefined
        ? 'Unexpected Turso platform response'
        : 'Turso platform request rejected'
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The client reports JSON error bodies as `TursoClientError` and other error bodies by message.
 * The package declares that class without exporting it at runtime, so it is recognized by name.
 */
function statusOf(error: unknown) {
  if (error instanceof Error && error.name === 'TursoClientError')
    return (error as TursoClientError).status;

  const status = error instanceof Error && /Status (\d{3})$/.exec(error.message)?.[1];

  return status ? Number(status) : undefined;
}
