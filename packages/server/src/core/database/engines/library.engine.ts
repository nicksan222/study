import { Injectable } from '@nestjs/common';

import { DatabaseEngine } from './database-engine.ts';
import type { EngineHandle, ReplicatedEngine } from './database-engine.ts';
import { LocalEngine } from './local.engine.ts';
import { TursoEngine } from './turso.engine.ts';

/**
 * The one place that decides which engine serves a library. The first replicated engine that
 * recognises the file opens it; any other library stays local. A new engine is added here.
 */
@Injectable()
export class LibraryEngine extends DatabaseEngine {
  private readonly replicated: readonly ReplicatedEngine[];

  constructor(
    private readonly local: LocalEngine,
    turso: TursoEngine
  ) {
    super();
    this.replicated = [turso];
  }

  async open(path: string): Promise<EngineHandle> {
    for (const engine of this.replicated) if (await engine.serves(path)) return engine.open(path);

    return this.local.open(path);
  }
}
