import { Module } from '@nestjs/common';
import { IntegrationsController } from './integrations.controller.ts';
import { IntegrationsService } from './integrations.service.ts';
import { IntegrationsRepository } from './integrations.repository.ts';

@Module({
  controllers: [IntegrationsController],
  providers: [IntegrationsService, IntegrationsRepository]
})
export class IntegrationsModule {}
