import { Injectable } from '@nestjs/common';

import { DatabaseEngine } from './database-engine.ts';
import type { EngineHandle } from './database-engine.ts';
import { LocalEngine } from './local.engine.ts';
import { TursoEngine } from './turso.engine.ts';

/**
 * The one place that decides which engine serves a library. Turso opens the files it
 * recognises as its own; any other library stays local. A new engine is added here.
 */
@Injectable()
export class LibraryEngine extends DatabaseEngine {
  constructor(
    private readonly local: LocalEngine,
    private readonly turso: TursoEngine
  ) {
    super();
  }

  async open(path: string): Promise<EngineHandle> {
    return (await this.turso.serves(path)) ? this.turso.open(path) : this.local.open(path);
  }
}
