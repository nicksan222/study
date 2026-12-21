import { sql } from 'drizzle-orm';

import type { Transaction } from '#core/database';

import type { LibraryPages } from './sync.types.ts';

/** The page size and count of the library as `tx` sees it; reading them pins its snapshot. */
export async function pageGeometry(
  tx: Pick<Transaction, 'get'>
): Promise<{ pageSize: number; pageCount: number }> {
  const row = await tx.get<{ pageSize: bigint; pageCount: bigint }>(
    sql`SELECT page_size AS pageSize, page_count AS pageCount FROM pragma_page_size(), pragma_page_count()`
  );

  return { pageSize: Number(row?.pageSize), pageCount: Number(row?.pageCount) };
}

/**
 * The host port over the library's file image. `open` runs `prepare` in a transaction over a
 * private copy of the library and gives `work` that copy's pages; the live library is never
 * written. What `prepare` deletes leaves no trace in the pages, so it can remove what must
 * not leave the device.
 */
export abstract class LibraryImage {
  abstract open<T>(
    prepare: (tx: Transaction) => Promise<void>,
    work: (pages: LibraryPages) => Promise<T>
  ): Promise<T>;
  /** A pulled copy is staged and becomes the library at the next start. */
  abstract restartPending(): Promise<boolean>;
}
