import { Global, Module } from '@nestjs/common';
import type { DynamicModule, Type } from '@nestjs/common';

import { Clock } from '#core/clock';
import { studyConfig } from '#core/config';
import { DatabaseModule } from '#core/database';
import { BunDatabaseModule } from '#core/database/bun';

/** Supplies a real isolated database to a scoped Nest TestingModule. */
@Global()
@Module({ imports: [DatabaseModule], providers: [Clock], exports: [Clock, DatabaseModule] })
export class DatabaseTestingModule {
  /** `host` implements the storage ports; the desktop's by default. */
  static forRoot(databasePath = ':memory:', host: Type = BunDatabaseModule): DynamicModule {
    return {
      module: DatabaseTestingModule,
      imports: [studyConfig({ databasePath }), host]
    };
  }
}
