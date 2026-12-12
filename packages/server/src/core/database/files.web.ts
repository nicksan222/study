/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Prepares database files in a Web Worker's origin private file system.              │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Stands in for `ensurePrivateFile`, which seeds and restricts a host file.              │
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

import { webStoragePool } from './sqlite-runtime.web.ts';

/** The part of the pool a swap uses, which writes only whole images. */
type PoolFiles = Pick<SAHPoolUtil, 'exportFile' | 'getFileNames' | 'unlink'> & {
  importDb(name: string, image: Uint8Array): Promise<unknown>;
};

const staged = (path: string) => `${path}.import`;

export function ensurePoolFile(_path: string, _initial: unknown): Promise<void> {
  return Promise.resolve();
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
