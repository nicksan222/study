import { Module } from '@nestjs/common';
import { APP_FILTER, DiscoveryModule } from '@nestjs/core';

import { DatabaseModule } from '../database/database.module.ts';
import { RpcRouterService } from './rpc-router.service.ts';
import { RpcController } from './rpc.controller.ts';
import { StudyErrorFilter } from './study-error.filter.ts';

@Module({
  imports: [DiscoveryModule, DatabaseModule],
  controllers: [RpcController],
  providers: [RpcRouterService, { provide: APP_FILTER, useClass: StudyErrorFilter }],
  exports: [RpcRouterService]
})
export class RpcModule {}
