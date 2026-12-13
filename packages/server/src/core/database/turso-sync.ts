import type { Database } from '@tursodatabase/sync';
import type { DatabaseOpts as BrowserOptions } from '@tursodatabase/sync-wasm';
import { notInArray, sql } from 'drizzle-orm';
import type { TursoDatabaseSyncDatabase } from 'drizzle-orm/tursodatabase-sync';

import { preferences } from './schema.ts';
import { SyncPausedError } from './sqlite-strategy.service.ts';
import type { Destination } from './sqlite-strategy.service.ts';

// Fail closed for new and private preference scopes, including deleted rows still
// present in Turso's outbound change log.
const sharedScopes = [
  'voice',
  'agent-rules',
  'quiz',
  'workspace',
  'concurrency',
  'appearance',
  'app',
  'llm',
  'material',
  'review',
  'model-catalog',
  'theme'
];

const privatePreferences = notInArray(preferences.scope, sharedScopes);

function shareable(row?: Record<string, unknown>) {
  return !row || (typeof row.scope === 'string' && sharedScopes.includes(row.scope));
}

type Replica = TursoDatabaseSyncDatabase & { $client: Database };

/** Credentials exist only during an explicit sync. A null URL keeps offline opens local. */
export class TursoSync {
  private destination?: Destination & { signal: AbortSignal };
  private receivedSuccess = false;

  options(path: string) {
    return {
      path,
      url: () => this.destination?.url ?? null,
      authToken: async () => this.destination?.authToken ?? '',
      fetch: Object.assign(this.send.bind(this), { preconnect: globalThis.fetch.preconnect }),
      transform: (change) => {
        if (
          change.tableName === 'preferences' &&
          ((!change.before && !change.after) ||
            !shareable(change.before) ||
            !shareable(change.after))
        )
          return { operation: 'skip' };

        return null;
      }
    } satisfies BrowserOptions;
  }

  async run(remote: Destination, db: Replica, afterPull: () => Promise<void>) {
    if (this.destination) throw new Error('Synchronization already active');

    this.destination = { ...remote, signal: AbortSignal.timeout(8000) };

    try {
      await checkSyncAllowed(db);
      // Publish local edits before a pull can replay the remote history.
      await this.push(db);

      const changed = await db.$client.pull();

      if (changed) await afterPull();

      return changed;
    } finally {
      this.destination = undefined;
    }
  }

  private async send(input: Parameters<typeof fetch>[0], init?: RequestInit) {
    const response = await (this.destination?.fetch ?? globalThis.fetch)(input, {
      ...init,
      credentials: 'omit',
      redirect: 'error',
      signal: this.destination?.signal
    });

    // A later transport error cannot tell us whether this request committed.
    if (response.ok) this.receivedSuccess = true;

    return response;
  }

  private async push(db: Replica) {
    this.receivedSuccess = false;

    try {
      await db.$client.push();
    } catch (error) {
      if (!this.receivedSuccess) throw error;

      // A partial push can lose local edits on replay. Keep the pause across restarts.
      await db
        .insert(preferences)
        .values({ scope: 'private.sync', key: 'conflict', value: 'true' });

      throw new SyncPausedError('Could not confirm the push. Synchronization paused.', {
        cause: error
      });
    }
  }
}

export async function verifyPreferences(db: TursoDatabaseSyncDatabase) {
  if (
    await db.get(
      sql`SELECT 1 FROM preferences WHERE ${privatePreferences} AND NOT (scope='private.sync' AND key='conflict' AND value='true') LIMIT 1`
    )
  )
    throw new Error('Remote library contains private device state');
}

async function checkSyncAllowed(db: Replica) {
  if (await db.get(sql`SELECT 1 FROM preferences WHERE scope='private.sync' AND key='conflict'`))
    throw new SyncPausedError('Synchronization paused after a rejected batch');

  // Skipping a write alone loses the local row on replay.
  if (await db.get(sql`SELECT 1 FROM preferences WHERE ${privatePreferences} LIMIT 1`))
    throw new Error('Device preferences must be stored outside the replica');

  // Pre-existing SQLite and restored backups have no change records for old rows.
  // Pulling over them would replace history that has never been sent.
  if (
    (await db.$client.stats()).lastPushUnixTime == null &&
    !(await db.get(
      sql`SELECT 1 FROM turso_cdc WHERE table_name='__drizzle_migrations' AND id=1 LIMIT 1`
    ))
  )
    throw new Error('Existing libraries require a full initial upload before synchronization');
}
