import { Global, Module } from '@nestjs/common';
import type { MiddlewareConsumer, NestModule } from '@nestjs/common';

import { AiCoreModule } from '#core/ai';
import { Clock } from '#core/clock';
import { DatabaseModule } from '#core/database';
import { HttpFetch } from '#core/http';
import { LiveModule } from '#core/live';
import { ObservabilityModule } from '#core/observability';
import { OutboxModule } from '#core/outbox';
import { OriginMiddleware, RpcModule } from '#core/rpc';
import { SandboxService } from '#core/sandbox';
import { SchedulingModule } from '#core/scheduling';
import { WorkflowEngineModule } from '#core/workflows';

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
    SchedulingModule
  ],
  providers: [Clock, HttpFetch, OriginMiddleware, SandboxService],
  exports: [
    Clock,
    HttpFetch,
    SandboxService,
    DatabaseModule,
    RpcModule,
    LiveModule,
    WorkflowEngineModule,
    OutboxModule,
    ObservabilityModule,
    AiCoreModule,
    SchedulingModule
  ]
})
export class CoreModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(OriginMiddleware).forRoutes('*path');
  }
}
