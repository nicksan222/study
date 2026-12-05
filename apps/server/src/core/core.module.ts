import { Global, Module } from '@nestjs/common';
import type { MiddlewareConsumer, NestModule } from '@nestjs/common';

import { AiCoreModule } from './ai/ai.module.ts';
import { BackupsModule } from './backups/backups.module.ts';
import { Clock } from './clock/clock.service.ts';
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
@Global()
@Module({
  imports: [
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
})
export class CoreModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(OriginMiddleware).forRoutes('*path');
  }
}
