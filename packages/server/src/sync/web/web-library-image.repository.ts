import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import type { Transaction } from '#core/database';
import { DatabaseService } from '#core/database';

import { applyUnavailable } from '../errors.ts';
import { LibraryImage, pageGeometry } from '../library-image.repository.ts';
import type { LibraryPages } from '../sync.types.ts';

/** The `secure_delete` settings by the value the pragma reports. */
const SECURE_DELETE = [
  sql`PRAGMA secure_delete = OFF`,
  sql`PRAGMA secure_delete = ON`,
  sql`PRAGMA secure_delete = FAST`
];

/** Ends the read transaction without committing what `prepare` changed. */
class Discard<T> {
  constructor(readonly result: T) {}
}

/**
 * The library pages through `sqlite_dbpage`, read inside one transaction that `prepare` writes to
 * and that is then rolled back: `sqlite_dbpage` sees the uncommitted pages, and `secure_delete`
 * overwrites what `prepare` deletes. There is no rebuild here, so bytes deleted before this
 * transaction, without `secure_delete`, can remain in free space. Pages written through
 * `sqlite_dbpage` on this connection leave its cached b-tree pages describing the old content, so
 * a pulled copy cannot be applied here: the browser can push but not pull.
 */
@Injectable()
export class WebLibraryImage extends LibraryImage {
  constructor(private readonly database: DatabaseService) {
    super();
  }

  /** Pulls are never applied here, so nothing waits for a restart. */
  async restartPending(): Promise<boolean> {
    return false;
  }

  open<T>(
    prepare: (tx: Transaction) => Promise<void>,
    work: (pages: LibraryPages) => Promise<T>
  ): Promise<T> {
    return this.database.attached(async (orm) => {
      const previous = await orm.get<{ secure_delete: bigint | number }>(sql`PRAGMA secure_delete`);

      await orm.run(SECURE_DELETE[1]!);

      try {
        return await orm.transaction(async (tx) => {
          await prepare(tx);

          const { pageSize, pageCount } = await pageGeometry(tx);

          throw new Discard(
            await work({
              pageSize,
              pageCount,
              read: async (offset, length) => {
                const first = offset / pageSize + 1;
                const pages = await tx.all<{ data: Uint8Array }>(
                  sql`SELECT data FROM sqlite_dbpage WHERE pgno BETWEEN ${first} AND ${first + length / pageSize - 1} ORDER BY pgno`
                );
                const bytes = new Uint8Array(length);

                for (const [index, { data }] of pages.entries()) bytes.set(data, index * pageSize);

                return bytes;
              },
              apply: () => Promise.reject(applyUnavailable())
            })
          );
        });
      } catch (error) {
        if (error instanceof Discard) return error.result as T;

        throw error;
      } finally {
        await orm.run(SECURE_DELETE[Number(previous?.secure_delete ?? 0)] ?? SECURE_DELETE[0]!);
      }
    });
  }
}
