/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Moves a plain SQLite library onto the Turso sync engine without losing it.          │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Sets the plain file aside; the engine forgets on its first pull what it did not write. │
 * │ - Replays the library's schema and rows under the engine, so it records every one.      │
 * │ - Resumes a takeover a crash interrupted from the file still set aside.                 │
 * │ - Hands the workflow work the plain library started to the engine's device.              │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { $ } from 'bun';
import { eq } from 'drizzle-orm';

import { localDevice } from './schema/workflow-engine/shared.ts';
import { workflow_instances } from './schema/workflow-engine/workflow-instances.ts';
import { workflow_signals } from './schema/workflow-engine/workflow-signals.ts';
import type { LocalDatabase } from './sqlite-driver.ts';
import { openSqlite } from './sqlite-runtime.ts';
import type { SqliteBinding, SqliteRow } from './sqlite-runtime.ts';
import type { TursoSqliteProxy } from './turso-runtime.ts';

/** The files the engine keeps beside a library; a takeover that did not finish leaves some. */
const engineFiles = ['', '-info', '-changes', '-wal', '-wal-revert', '-shm'];

/** Where a plain library waits while the engine rebuilds it. */
export const setAsidePath = (path: string) => `${path}.plain`;

/**
 * Sets a plain library at `path` aside for the engine to rebuild, and clears what an earlier
 * attempt left. Returns the set-aside file, or nothing when the engine already owns the library.
 */
export async function setAsidePlainLibrary(path: string): Promise<string | undefined> {
  const plain = setAsidePath(path);

  if (!(await Bun.file(plain).exists())) {
    if ((await Bun.file(path + '-info').exists()) || !(await Bun.file(path).exists()))
      return undefined;

    const sqlite = await openSqlite(path);

    try {
      // Everything committed moves into the main file, the only one set aside.
      const result = sqlite.query<SqliteRow, []>('PRAGMA wal_checkpoint(TRUNCATE)').get();

      if (result?.busy !== 0n) throw new Error('Library checkpoint is busy');
    } finally {
      sqlite.close(true);
    }

    await $`mv ${path} ${plain}`.quiet();
  }

  for (const suffix of engineFiles) await $`rm -f ${path + suffix}`.quiet();

  return plain;
}

/** Recreates `plain`'s tables, rows, indexes and triggers through the engine, in one transaction. */
export async function replayLibrary(plain: string, engine: TursoSqliteProxy): Promise<void> {
  const sqlite = await openSqlite(plain, 'readonly');

  try {
    // Rows go in before indexes and triggers exist, so no trigger fires on a copied row.
    const objects = sqlite
      .query<{ type: string; name: string; sql: string }, []>(
        String.raw`SELECT type, name, sql FROM sqlite_schema
          WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite\_%' ESCAPE '\'
          ORDER BY type <> 'table', rowid`
      )
      .all();

    await engine.run('BEGIN', []);

    for (const { type, name, sql } of objects) {
      await engine.run(sql, []);

      if (type !== 'table') continue;

      const table = `"${name.replaceAll('"', '""')}"`;

      for (const row of sqlite
        .query<Record<string, SqliteBinding>, []>(`SELECT * FROM ${table}`)
        .iterate()) {
        const values = Object.values(row);

        await engine.run(
          `INSERT INTO ${table} VALUES (${values.map(() => '?').join(', ')})`,
          values
        );
      }
    }

    await engine.run('COMMIT', []);
  } finally {
    sqlite.close();
  }
}

/** The id the engine gave this copy of the library, unique to it among every replica. */
export async function engineDevice(path: string): Promise<string> {
  const { client_unique_id: device } = await Bun.file(path + '-info').json();

  if (typeof device !== 'string' || device === '') throw new TypeError('Invalid sync engine info');

  return device;
}

/**
 * Hands the runs and signals the plain library started to `device`,
 * before the engine pushes any of them. The device that starts work owns it.
 */
export async function adoptLocalWork(orm: LocalDatabase, device: string): Promise<void> {
  await orm.transaction(async (tx) => {
    for (const table of [workflow_instances, workflow_signals])
      await tx.update(table).set({ device }).where(eq(table.device, localDevice)).run();
  });
}
