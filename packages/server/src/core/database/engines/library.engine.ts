import { Injectable } from '@nestjs/common';

import { DatabaseEngine } from './database-engine.ts';
import type { Library } from './database-engine.ts';
import { SqliteEngine } from './sqlite/sqlite.engine.ts';
import { TursoEngine } from './turso/turso.engine.ts';

/**
 * The one place that decides which engine serves a library. Turso opens the files it
 * recognises as its own; SQLite opens every other library. A new engine is added here.
 */
@Injectable()
export class LibraryEngine extends DatabaseEngine {
  constructor(
    private readonly sqlite: SqliteEngine,
    private readonly turso: TursoEngine
  ) {
    super();
  }

  async open(path: string, changed: () => void): Promise<Library> {
    return (await this.turso.serves(path))
      ? this.turso.open(path, changed)
      : this.sqlite.open(path);
  }
}
