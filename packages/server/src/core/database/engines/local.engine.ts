import { Injectable } from '@nestjs/common';

import { Db } from '../db.ts';
import { DatabaseEngine } from './database-engine.ts';
import type { EngineHandle } from './database-engine.ts';

/** The library as one file on this machine, on the host's SQLite. It has no remote. */
@Injectable()
export class LocalEngine extends DatabaseEngine {
  async open(path: string): Promise<EngineHandle> {
    const { orm, close } = await Db.openLibrary(path);

    return { orm, close, sync: async () => ({ pulled: false }) };
  }
}
