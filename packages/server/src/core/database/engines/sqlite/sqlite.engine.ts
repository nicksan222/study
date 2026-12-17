import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { Db } from '../../db.ts';
import { DatabaseEngine } from '../database-engine.ts';
import type { Library } from '../database-engine.ts';

/** The library as one SQLite file on this machine. It has no remote. */
@Injectable()
export class SqliteEngine extends DatabaseEngine {
  async open(path: string): Promise<Library> {
    const { orm, close } = await Db.openLibrary(path);

    return {
      orm,
      close,
      copy: async (target, maximumBytes) => {
        const pages = await orm.get<{ bytes: number | bigint }>(
          sql`SELECT page_count * page_size AS bytes FROM pragma_page_count(), pragma_page_size()`
        );

        if (Number(pages?.bytes ?? 0) > maximumBytes)
          throw new RangeError('Snapshot exceeds size bound');

        await Bun.file(target)
          .delete()
          .catch(() => {});
        await orm.run(sql`VACUUM INTO ${target}`);
      }
    };
  }
}
