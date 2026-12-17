import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { Db } from '../db.ts';
import { DatabaseEngine } from './database-engine.ts';
import type { EngineHandle } from './database-engine.ts';

/** The library as one file on this machine, on the host's SQLite. It has no remote. */
@Injectable()
export class LocalEngine extends DatabaseEngine {
  async open(path: string): Promise<EngineHandle> {
    const { orm, close } = await Db.openLibrary(path);

    return {
      orm,
      close,
      sync: async () => ({ pulled: false }),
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

        if (Bun.file(target).size > maximumBytes) {
          await Bun.file(target).delete();

          throw new RangeError('Snapshot exceeds size bound');
        }
      }
    };
  }
}
