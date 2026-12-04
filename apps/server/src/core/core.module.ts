import { Module } from '@nestjs/common';
import type { DynamicModule, MiddlewareConsumer, NestModule } from '@nestjs/common';

import { Clock } from './clock/clock.service.ts';
import { ConfigModule } from './config/config.module.js';
import { STUDY_OPTIONS, studyOptions } from './config/study-options.ts';
import type { StudyOptions } from './config/study-options.ts';
import { DatabaseModule } from './database/database.module.ts';
import { LiveModule } from './live/live.module.ts';
import { OutboxModule } from './outbox/outbox.module.ts';
import { OriginMiddleware } from './rpc/origin.middleware.ts';
import { RpcModule } from './rpc/rpc.module.ts';
import { WorkflowEngineModule } from './workflows/workflow-engine.module.ts';

/** Process-wide infrastructure every feature module may inject. */
@Module({
  imports: [ConfigModule]
})
export class CoreModule implements NestModule {
  static forRoot(
    options: Partial<StudyOptions> & Pick<StudyOptions, 'databasePath'>
  ): DynamicModule {
    return {
      module: CoreModule,
      global: true,
      imports: [
        DatabaseModule,
        RpcModule,
        LiveModule,
        WorkflowEngineModule.forRoot({}),
        OutboxModule.forRoot({})
      ],
      providers: [
        { provide: STUDY_OPTIONS, useValue: studyOptions(options) },
        Clock,
        OriginMiddleware
      ],
      exports: [
        STUDY_OPTIONS,
        Clock,
        DatabaseModule,
        RpcModule,
        LiveModule,
        WorkflowEngineModule,
        OutboxModule
      ]
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(OriginMiddleware).forRoutes('*path');
  }
}
