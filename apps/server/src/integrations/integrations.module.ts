import { Module } from '@nestjs/common';

import { NotesModule } from '../notes/notes.module.ts';
import { PagesModule } from '../pages/pages.module.ts';
import { SourcesModule } from '../sources/sources.module.ts';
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
  ],
  exports: [IntegrationsService]
})
export class IntegrationsModule {}
