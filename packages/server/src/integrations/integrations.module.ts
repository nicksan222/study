import { Module } from '@nestjs/common';

import { NotesModule } from '#notes';
import { PagesModule } from '#pages';
import { SourcesModule } from '#sources';

import { IntegrationImportPlanningService } from './integration-import-planning.service.ts';
import { IntegrationsController } from './integrations.controller.ts';
import { IntegrationsRepository } from './integrations.repository.ts';
import { IntegrationsService } from './integrations.service.ts';
import { IntegrationImportWorkflow } from './workflows/integration-import.workflow.ts';

@Module({
  imports: [NotesModule, PagesModule, SourcesModule],
  controllers: [IntegrationsController],
  providers: [
    IntegrationsService,
    IntegrationsRepository,
    IntegrationImportPlanningService,
    IntegrationImportWorkflow
  ]
})
export class IntegrationsModule {}
