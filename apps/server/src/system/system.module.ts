import { Module } from '@nestjs/common';
import { SystemController } from './system.controller.ts';
import { SystemService } from './system.service.ts';
import { SystemRepository } from './system.repository.ts';

@Module({
  controllers: [SystemController],
  providers: [SystemService, SystemRepository]
})
export class SystemModule {}
