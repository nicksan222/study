/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Prepares database files in a Web Worker's origin private file system.              │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Stands in for `ensurePrivateFile`, which seeds and restricts a host file, and refuses  │
 * │   a stored library made with another schema baseline before the migrator replays it.     │
 * │ - Deletes the stored library once the person chooses to start a new one.                 │
 * │ - Stages an imported library file beside the live one, and swaps it in before the next   │
 * │   connection opens, in place of a host's restore journal.                                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The storage pool creates a missing file when SQLite opens it, and the origin's storage   │
 * │ is private to it, so the migrator builds the schema from empty without a seed.           │
 * │ The pool names a file only once its bytes are written, so a staged file is whole or      │
 * │ absent. It stays staged until the swap completes: a boot that stops part way repeats the │
 * │ swap, and never leaves this browser without a library.                                   │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import type { SAHPoolUtil } from '@sqlite.org/sqlite-wasm';

import { StudyError } from '../../api/errors.ts';
import migrations from './generated/migrations.json' with { type: 'json' };
import { openWebSqlite, webStoragePool } from './sqlite-runtime.web.ts';

/** The part of the pool a swap uses, which writes only whole images. */
type PoolFiles = Pick<SAHPoolUtil, 'exportFile' | 'getFileNames' | 'unlink'> & {
  importDb(name: string, image: Uint8Array): Promise<unknown>;
};

const staged = (path: string) => `${path}.import`;

/**
 * There are no migrations from another baseline: the migrator would replay this build's over
 * the stored tables and fail. Opening creates a missing file, which the migrator then builds.
 */
export async function ensurePoolFile(
  path: string,
  _initial: unknown,
  open: (path: string) => ReturnType<typeof openWebSqlite> = openWebSqlite
): Promise<void> {
  const sqlite = await open(path);

  try {
    const tables = sqlite.query("SELECT name FROM sqlite_schema WHERE type = 'table'").all();

    if (!tables.length) return;

    const baseline =
      tables.some(({ name }) => name === '__drizzle_migrations') &&
      sqlite.query('SELECT 1 FROM __drizzle_migrations WHERE name = ?').get(migrations[0]?.name);

    if (!baseline)
      throw new StudyError('unsupported', 'The stored library has another schema baseline', {
        reason: 'database.unsupported_baseline'
      });
  } finally {
    sqlite.close();
  }
}

/** Runs while no connection is open, after the person has chosen to start a new library. */
export async function deleteWebLibrary(path: string, files?: PoolFiles): Promise<void> {
  const pool = files ?? (await webStoragePool());

  // A staged import would otherwise replace the new library at the next boot.
  for (const name of [path, `${path}-journal`, `${path}-wal`, staged(path)]) pool.unlink(name);
}

/** Replace any earlier staged file with a validated library image, for the next boot. */
export async function stageWebLibrary(
  path: string,
  image: Uint8Array,
  files?: PoolFiles
): Promise<void> {
  const pool = files ?? (await webStoragePool());

  pool.unlink(staged(path));
  await pool.importDb(staged(path), image);
}

/** Runs while no connection is open, so nothing writes to either file during the swap. */
export async function activateStagedLibrary(path: string, files?: PoolFiles): Promise<void> {
  const pool = files ?? (await webStoragePool());

  if (!pool.getFileNames().includes(staged(path))) return;

  const image = pool.exportFile(staged(path));

  // A leftover journal would roll the replaced library's last transaction into the new one.
  for (const name of [path, `${path}-journal`, `${path}-wal`]) pool.unlink(name);

  await pool.importDb(path, image);
  pool.unlink(staged(path));
}
