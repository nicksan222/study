import { sql } from 'drizzle-orm';

import type { LibraryDatabase } from './database.strategy.ts';

/** Free space worth the time it takes to give back. */
const WORTH_RECLAIMING = 64 * 1024 * 1024;

/**
 * Makes the library file smaller once much of it is unused, which SQLite never does by itself.
 * Removing videos frees that much.
 */
export async function reclaimSpace(orm: LibraryDatabase): Promise<void> {
  const free = await orm.get<{ bytes: number | bigint }>(
    sql`SELECT freelist_count * page_size AS bytes FROM pragma_freelist_count(), pragma_page_size()`
  );

  if (Number(free?.bytes ?? 0) > WORTH_RECLAIMING) await orm.run(sql`VACUUM`);
}

/** The bytes a complete copy of the library takes. */
export async function librarySize(orm: LibraryDatabase): Promise<number> {
  const pages = await orm.get<{ bytes: number | bigint }>(
    sql`SELECT page_count * page_size AS bytes FROM pragma_page_count(), pragma_page_size()`
  );

  return Number(pages?.bytes ?? 0);
}
