import { sql } from 'drizzle-orm';

import { Db } from './db.ts';
import { temporaryDirectory } from './files.ts';
import type { LiveDatabase } from './live-database.ts';

/** Capture only Study data. Turso's change log can include deleted rows and must stay local. */
export async function exportSnapshot(
  database: LiveDatabase,
  path: string,
  maximumBytes: number
): Promise<void> {
  await using directory = await temporaryDirectory('study-export-');
  const source = directory.path + '/source.sqlite';

  await database.exclusive(async (orm) => {
    const checkpoint = await orm.get<{ busy: bigint }>(sql`PRAGMA wal_checkpoint(TRUNCATE)`);

    if (checkpoint?.busy !== 0n) throw new Error('Database checkpoint is busy');

    // Keep the connection queue locked until the owner's committed pages are copied.
    const file = Bun.file(database.path);

    if (file.size > maximumBytes) throw new RangeError('Database exceeds the backup size limit');

    await Bun.write(source, file);
  });

  await Db.exportReplica(source, path, maximumBytes);
}
