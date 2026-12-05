import { Global, Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';

import { Clock } from '../../src/core/clock/clock.service.ts';
import { studyConfig } from '../../src/core/config/study-options.ts';
import { DatabaseModule } from '../../src/core/database/database.module.ts';

/** Supplies a real isolated database to a scoped Nest TestingModule. */
@Global()
@Module({ imports: [DatabaseModule], providers: [Clock], exports: [Clock, DatabaseModule] })
export class DatabaseTestingModule {
  static forRoot(databasePath = ':memory:'): DynamicModule {
    return { module: DatabaseTestingModule, imports: [studyConfig({ databasePath })] };
  }
}
