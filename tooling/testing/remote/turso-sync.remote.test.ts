/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies a Turso-connected library end to end against a real Turso account.        │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Works offline on one device, syncs, and reads the same library on a second device.     │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The test creates its own Turso database and deletes it, however the test ends.           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import type { StudyClient } from '@study/server/api';
import { createTestApp } from '@study/server/testing';
import { temporaryDirectory } from '@study/server/testing/support';
import { requireEnvironment } from '@study/tooling/testing/environment';
import { createClient } from '@tursodatabase/api';
import { connect } from '@tursodatabase/sync';
import type { Database } from '@tursodatabase/sync';
import { test } from 'vite-plus/test';
import type { TestContext } from 'vite-plus/test';

const { TURSO_PLATFORM_TOKEN: token } = requireEnvironment('TURSO_PLATFORM_TOKEN');

interface Remote {
  name: string;
  url: string;
  authToken: string;
}

/** A new database in the token owner's personal organization, deleted when the test finishes. */
async function tursoDatabase(onTestFinished: TestContext['onTestFinished']) {
  const organizations = await createClient({ token, org: 'memberships' }).organizations.list();
  const organization = organizations.find(({ type }) => type === 'personal');

  if (!organization)
    throw new Error(
      `TURSO_PLATFORM_TOKEN has no personal organization (found: ${organizations.map(({ slug }) => slug).join(', ') || 'none'})`
    );

  const { databases } = createClient({ token, org: organization.slug });
  const name = `study-e2e-${crypto.randomUUID().slice(0, 8)}`;
  const { hostname } = await databases.create(name, { group: 'default', useTursoDb: true });

  onTestFinished(async () => {
    await databases.delete(name);
  });
  const { jwt } = await databases.createToken(name);

  return { name, url: `turso://${hostname}`, authToken: jwt } satisfies Remote;
}

/** Opens `path` on the sync engine, as the app's sync runner does, until `work` settles. */
async function engine<T>(
  path: string,
  options: Omit<Parameters<typeof connect>[0], 'path'>,
  work: (db: Database) => Promise<T>
) {
  const db = await connect({ path, ...options });

  try {
    return await work(db);
  } finally {
    await db.close();
  }
}

/** Runs the real Study server on the library at `path` for one app session. */
async function session<T>(path: string, work: (client: StudyClient) => Promise<T>) {
  await using app = await createTestApp({ databasePath: path });

  return await work(app.client);
}

const titles = async (client: StudyClient) =>
  (await client.notes.list({ limit: 100 })).items.map((note) => note.title).sort();

test(
  'a Turso library keeps offline work and opens it on another device',
  { timeout: 180_000 },
  async ({ expect, onTestFinished }) => {
    const remote = await tursoDatabase(onTestFinished);
    await using laptop = await temporaryDirectory({ prefix: 'study-laptop-' });
    await using phone = await temporaryDirectory({ prefix: 'study-phone-' });
    const library = `${laptop.path}/library.db`;
    let online = false;
    const connection = { url: () => (online ? remote.url : null), authToken: remote.authToken };

    // A new connected library starts on the engine, so it records every change from the first migration.
    await engine(library, connection, async () => undefined);

    // Offline: the engine has no URL, so nothing leaves the laptop.
    await session(library, async (client) => {
      const cells = await client.notes.create({ title: 'Cell biology' });

      await client.notes.create({ title: 'DNA' });
      await client.notes.rename({ id: cells.id, title: 'Cells' });
      expect(await titles(client)).toEqual(['Cells', 'DNA']);
    });

    // Connecting keeps the credentials in the library itself, then the laptop goes online and pushes.
    await engine(library, connection, async (db) => {
      await db.run(
        'INSERT INTO sync_binding (id, provider, url, token, database_name) VALUES (1, ?, ?, ?, ?)',
        'turso',
        remote.url,
        remote.authToken,
        remote.name
      );
      online = true;
      await db.push();
    });

    // The laptop goes away for a while; the work must outlive it on Turso alone.
    // oxlint-disable-next-line study/test-infrastructure -- The minute away is the scenario, not a wait for state.
    await Bun.sleep(60_000);

    const phoneLibrary = `${phone.path}/library.db`;
    const binding = await engine(phoneLibrary, remote, (db) =>
      db.get('SELECT provider, database_name FROM sync_binding')
    );

    expect(binding).toEqual({ provider: 'turso', database_name: remote.name });
    await session(phoneLibrary, async (client) => {
      expect(await titles(client)).toEqual(['Cells', 'DNA']);
    });
  }
);
