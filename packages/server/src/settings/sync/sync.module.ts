import { Module } from '@nestjs/common';

import { SyncController } from './sync.controller.ts';
import { SyncRepository } from './sync.repository.ts';
import { SyncService } from './sync.service.ts';

@Module({
  controllers: [SyncController],
  providers: [SyncService, SyncRepository]
})
export class SyncModule {}
