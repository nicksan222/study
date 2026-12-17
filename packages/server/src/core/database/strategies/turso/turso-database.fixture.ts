/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Gives a remote test its own Turso database for as long as the test holds it.       │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Creates a database in the token owner's personal organization.                         │
 * │ - Deletes it when disposed, however the test ends.                                       │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { createClient } from '@tursodatabase/api';

const platform = 'https://api.turso.tech/v1';

/** The API answers with a bare array; `@tursodatabase/api` expects `{ organizations }` and reads none. */
type Organizations = { slug: string; type: 'personal' | 'team' }[];

async function personalOrganization(token: string) {
  const response = await fetch(`${platform}/organizations`, {
    headers: { authorization: `Bearer ${token}` }
  });

  if (!response.ok) throw new Error(`Turso organizations: HTTP ${response.status}`);

  const found = (await response.json()) as Organizations;
  const personal = found.find(({ type }) => type === 'personal');

  if (!personal)
    throw new Error(
      `No personal Turso organization (found: ${found.map((o) => o.slug).join(', ')})`
    );

  return personal.slug;
}

/** A database the app can replicate with, as connecting a library would provision it. */
export interface TursoDatabase extends AsyncDisposable {
  readonly name: string;
  readonly url: string;
  readonly authToken: string;
  /** Whether the platform still lists the database. */
  exists(): Promise<boolean>;
}

/** A fresh Turso database, deleted on dispose. */
export async function tursoDatabase(token: string): Promise<TursoDatabase> {
  const { databases } = createClient({ token, org: await personalOrganization(token) });
  const name = `study-e2e-${crypto.randomUUID().slice(0, 8)}`;
  const { hostname } = await databases.create(name, { group: 'default', useTursoDb: true });
  const remove = () => databases.delete(name);
  const { jwt } = await databases.createToken(name).catch(async (error: unknown) => {
    await remove();

    throw error;
  });

  return {
    name,
    url: `turso://${hostname}`,
    authToken: jwt,
    exists: () =>
      databases.get(name).then(
        () => true,
        () => false
      ),
    [Symbol.asyncDispose]: async () => {
      await remove();
    }
  };
}
