import { Module } from '@nestjs/common';

import { DatabaseModule } from '../database/database.module.ts';
import { RpcModule } from '../rpc/rpc.module.ts';
import { LiveRegistryService } from './live-registry.service.ts';
import { LiveGateway } from './live.gateway.ts';

@Module({
  imports: [DatabaseModule, RpcModule],
  providers: [LiveRegistryService, LiveGateway],
  exports: [LiveRegistryService]
})
export class LiveModule {}
