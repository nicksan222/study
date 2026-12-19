import { Global, Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';

import { Clock } from '#core/clock';
import { studyConfig } from '#core/config';
import { DatabaseModule } from '#core/database';
import { BunDatabaseModule } from '#core/database/bun';

/** Supplies a real isolated database to a scoped Nest TestingModule. */
@Global()
@Module({ imports: [DatabaseModule], providers: [Clock], exports: [Clock, DatabaseModule] })
export class DatabaseTestingModule {
  static forRoot(databasePath = ':memory:'): DynamicModule {
    return {
      module: DatabaseTestingModule,
      imports: [studyConfig({ databasePath }), BunDatabaseModule]
    };
  }
}
