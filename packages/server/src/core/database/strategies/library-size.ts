import { sql } from 'drizzle-orm';

import type { LibraryDatabase } from './database.strategy.ts';

/** The bytes a complete copy of the library takes. */
export async function librarySize(orm: LibraryDatabase): Promise<number> {
  const pages = await orm.get<{ bytes: number | bigint }>(
    sql`SELECT page_count * page_size AS bytes FROM pragma_page_count(), pragma_page_size()`
  );

  return Number(pages?.bytes ?? 0);
}
