import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { DatabaseService } from '#core/database';

import { applyUnavailable } from '../errors.ts';
import { LibraryImage, pageGeometry } from '../library-image.repository.ts';
import type { LibraryPages } from '../sync.types.ts';

/**
 * The library pages through `sqlite_dbpage`, read inside one transaction. Pages written through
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

  open<T>(work: (pages: LibraryPages) => Promise<T>): Promise<T> {
    return this.database.attached((orm) =>
      orm.transaction(async (tx) => {
        const { pageSize, pageCount } = await pageGeometry(tx);

        return work({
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
        });
      })
    );
  }
}
