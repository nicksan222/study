import { Module } from '@nestjs/common';

import { SystemController } from './system.controller.ts';
import { SystemRepository } from './system.repository.ts';
import { SystemService } from './system.service.ts';

@Module({
  controllers: [SystemController],
  providers: [SystemService, SystemRepository],
  exports: [SystemService]
})
export class SystemModule {}
