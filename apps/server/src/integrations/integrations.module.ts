import { Module } from '@nestjs/common';

import { IntegrationsController } from './integrations.controller.ts';
import { IntegrationsRepository } from './integrations.repository.ts';
import { IntegrationsService } from './integrations.service.ts';

@Module({
  controllers: [IntegrationsController],
  providers: [IntegrationsService, IntegrationsRepository]
})
export class IntegrationsModule {}
