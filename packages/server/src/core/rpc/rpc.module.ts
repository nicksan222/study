import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, DiscoveryModule } from '@nestjs/core';

import { DatabaseModule } from '#core/database';

import { OpenApiController } from './openapi.controller.ts';
import { RpcChangesInterceptor } from './rpc-changes.interceptor.ts';
import { RpcRouterService } from './rpc-router.service.ts';
import { RpcController } from './rpc.controller.ts';
import { StudyErrorFilter } from './study-error.filter.ts';

@Module({
  imports: [DiscoveryModule, DatabaseModule],
  controllers: [RpcController, OpenApiController],
  providers: [
    RpcRouterService,
    { provide: APP_FILTER, useClass: StudyErrorFilter },
    { provide: APP_INTERCEPTOR, useClass: RpcChangesInterceptor }
  ],
  exports: [RpcRouterService]
})
export class RpcModule {}
