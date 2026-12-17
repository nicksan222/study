import { Module } from '@nestjs/common';

import { DatabaseEngine } from './database-engine.ts';
import { LibraryEngine } from './library.engine.ts';
import { SqliteEngine } from './sqlite/sqlite.engine.ts';
import { TursoEngine } from './turso/turso.engine.ts';

/** Provides the library's engine. Engines and their clients stay private to this module. */
@Module({
  providers: [SqliteEngine, TursoEngine, { provide: DatabaseEngine, useClass: LibraryEngine }],
  exports: [DatabaseEngine]
})
export class DatabaseEnginesModule {}
