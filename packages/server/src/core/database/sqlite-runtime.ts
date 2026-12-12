/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Opens SQLite connections on the host's SQLite driver.                              │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Opens every raw connection, so one module names the driver behind the database.        │
 * │ - Selects the shipped extension-capable library on macOS before the first open.          │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses the bundled library in releases and Homebrew SQLite during local development.       │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { Database } from 'bun:sqlite';

let configured: Promise<void> | undefined;

/** A synchronous connection in the shape of Bun's driver, which Drizzle's session is written against. */
export type Sqlite = Database;

/** Open a connection that reads integers as bigint, once the host's SQLite library is selected. */
export async function openSqlite(path: string, access?: 'readonly'): Promise<Sqlite> {
  await configureSqliteRuntime();

  return new Database(
    path,
    access === 'readonly' ? { readonly: true, safeIntegers: true } : { safeIntegers: true }
  );
}

/** Open a writable in-memory connection over a serialized database image. */
export async function deserializeSqlite(bytes: Uint8Array): Promise<Sqlite> {
  await configureSqliteRuntime();

  return Database.deserialize(bytes, { safeIntegers: true });
}

/** Bun uses the restricted system SQLite on macOS unless a full library is selected. */
function configureSqliteRuntime(): Promise<void> {
  if (process.platform !== 'darwin') return Promise.resolve();

  return (configured ??= (async () => {
    const bundled = Bun.fileURLToPath(
      new URL('libsqlite3.dylib', Bun.pathToFileURL(process.execPath))
    );
    let library = bundled;

    if (!(await Bun.file(bundled).exists())) {
      const child = Bun.spawn(['brew', '--prefix', 'sqlite'], { stdout: 'pipe', stderr: 'pipe' });
      const [prefix, stderr, status] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited
      ]);

      if (status !== 0) throw new Error(`Cannot locate SQLite library: ${stderr}`);

      library = Bun.fileURLToPath(
        new URL('lib/libsqlite3.dylib', Bun.pathToFileURL(`${prefix.trim()}/`))
      );
    }

    if (!Database.setCustomSQLite(library))
      throw new Error('Cannot load the extension-capable SQLite library');
  })());
}
