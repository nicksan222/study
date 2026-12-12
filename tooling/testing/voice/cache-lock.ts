import { Database, SQLiteError } from 'bun:sqlite';

const busyRetryMs = 250;

function acquire(lock: Database) {
  try {
    lock.run('BEGIN IMMEDIATE');

    return true;
  } catch (error) {
    if (error instanceof SQLiteError && error.code === 'SQLITE_BUSY') return false;

    throw error;
  }
}

/** SQLite's writer lock works across processes and releases on exit, even after a crash. */
export async function withFixtureCacheLock<A>(lockPath: string, prepare: () => Promise<A>) {
  using lock = new Database(lockPath);

  // Another process owns the cache; SQLite offers no wake-up, so wait for its lock to clear.
  while (!acquire(lock)) await Bun.sleep(busyRetryMs);

  return await prepare();
}
