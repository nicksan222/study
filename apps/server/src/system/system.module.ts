import { Module } from '@nestjs/common';

import { BackupsModule } from '#core/backups/backups.module';

import { SystemController } from './system.controller.ts';
import { SystemRepository } from './system.repository.ts';
import { SystemService } from './system.service.ts';

@Module({
  imports: [BackupsModule],
  controllers: [SystemController],
  providers: [SystemService, SystemRepository]
})
export class SystemModule {}
