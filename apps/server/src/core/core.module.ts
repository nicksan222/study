import { Module } from '@nestjs/common';
import type { DynamicModule, MiddlewareConsumer, NestModule } from '@nestjs/common';

import { AiCoreModule } from './ai/ai.module.ts';
import { BackupsModule } from './backups/backups.module.ts';
import { Clock } from './clock/clock.service.ts';
import { StudyConfigModule } from './config/config.module.ts';
import type { StudyOptionsInput } from './config/study-options.ts';
import { DatabaseModule } from './database/database.module.ts';
import { HttpFetch } from './http/http-fetch.service.ts';
import { LiveModule } from './live/live.module.ts';
import { ObservabilityModule } from './observability/observability.module.ts';
import { OutboxModule } from './outbox/outbox.module.ts';
import { OriginMiddleware } from './rpc/origin.middleware.ts';
import { RpcModule } from './rpc/rpc.module.ts';
import { SchedulingModule } from './scheduling/scheduling.module.ts';
import { SpeechModule } from './speech/speech.module.ts';
import { WorkflowEngineModule } from './workflows/workflow-engine.module.ts';

/** Process-wide infrastructure every feature module may inject. */
@Module({})
export class CoreModule implements NestModule {
  static forRoot(options: StudyOptionsInput = {}): DynamicModule {
    return {
      module: CoreModule,
      global: true,
      imports: [
        StudyConfigModule.forRoot(options),
        ObservabilityModule,
        DatabaseModule,
        RpcModule,
        LiveModule,
        WorkflowEngineModule.forRoot({}),
        OutboxModule.forRoot({}),
        AiCoreModule,
        SchedulingModule,
        SpeechModule,
        BackupsModule
      ],
      providers: [Clock, HttpFetch, OriginMiddleware],
      exports: [
        StudyConfigModule,
        Clock,
        HttpFetch,
        DatabaseModule,
        RpcModule,
        LiveModule,
        WorkflowEngineModule,
        OutboxModule,
        ObservabilityModule,
        AiCoreModule,
        SchedulingModule,
        SpeechModule,
        BackupsModule
      ]
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(OriginMiddleware).forRoutes('*path');
  }
}
