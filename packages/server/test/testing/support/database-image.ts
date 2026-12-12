import { sql } from 'drizzle-orm';

/** Integrity and subject names of a serialized database image, read through the database owner. */
export async function readDatabaseImage(bytes: Uint8Array) {
  // Loaded on call: this barrel also serves browser tests, where the Bun database module cannot load.
  const { Db } = await import('../../../src/core/database/db.ts');
  const db = await Db.deserialize(bytes);

  try {
    return {
      integrity: db.orm
        .all<{ integrity_check: string }>(sql`PRAGMA integrity_check`)
        .map((row) => row.integrity_check),
      projects: db.orm.all<{ name: string }>(sql`SELECT name FROM projects`).map((row) => row.name)
    };
  } finally {
    db.close();
  }
}
