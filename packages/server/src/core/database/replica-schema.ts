import type { Database } from '@tursodatabase/sync';
import { sql } from 'drizzle-orm';
import type { TursoDatabaseSyncDatabase } from 'drizzle-orm/tursodatabase-sync';

type Entry = { type: 'table' | 'index' | 'trigger'; name: string; sql: string };

/** Let Turso render the migrated schema. A receipt alone cannot detect missing constraints. */
export async function readSchema(db: TursoDatabaseSyncDatabase) {
  const rows = await db.all<Entry>(sql`
    SELECT type, name, sql FROM sqlite_schema
    WHERE type IN ('table', 'index', 'trigger') AND sql IS NOT NULL
      -- The SDK creates these tables only when replication starts.
      AND NOT (type = 'table' AND name IN ('turso_cdc', 'turso_cdc_version', 'turso_sync_last_change_id',
        '__turso_internal_seq___turso_internal_autoincrement_turso_cdc'))
  `);
  const objects = new Map<string, string>();
  const triggers = new Map<string, string>();

  for (const row of rows) {
    if (row.type === 'trigger') triggers.set(row.name, row.sql);
    else {
      // The sync engine adds IF NOT EXISTS to replayed indexes.
      const ddl = row.sql.replace(/^(CREATE (?:UNIQUE )?INDEX) IF NOT EXISTS /, '$1 ');

      objects.set(row.name, ddl);
    }
  }

  return { objects, triggers };
}

export type Schema = Awaited<ReturnType<typeof readSchema>>;

export async function verifySchema(
  db: TursoDatabaseSyncDatabase & { $client: Database },
  actual: Schema,
  expected: Schema
) {
  for (const [name, ddl] of expected.objects) {
    if (actual.objects.get(name) !== ddl) throw new Error(`Invalid library schema for ${name}`);
  }

  if (actual.objects.size !== expected.objects.size) throw new Error('Unexpected library schema');

  // A bootstrap can omit all triggers. Only restore trusted definitions, never peer SQL.
  if (!actual.triggers.size) {
    const restore = db.$client.transactionAsync(async (tx) => {
      for (const ddl of expected.triggers.values()) await tx.exec(ddl);
    });

    await restore();
    actual.triggers = (await readSchema(db)).triggers;
  }

  if (actual.triggers.size !== expected.triggers.size)
    throw new Error('Incomplete library triggers');

  for (const [name, ddl] of expected.triggers) {
    if (actual.triggers.get(name) !== ddl) throw new Error('Incomplete library triggers');
  }

  if (await db.get(sql`PRAGMA foreign_key_check`)) throw new Error('Invalid replica references');
}
