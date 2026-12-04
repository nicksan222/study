import { Module } from '@nestjs/common';

import { NotesModule } from '../notes/notes.module.ts';
import { PagesModule } from '../pages/pages.module.ts';
import { SourcesModule } from '../sources/sources.module.ts';
import { WrittenExamAgent } from './agents/written-exam.agent.ts';
import { MaterialsController } from './materials.controller.ts';
import { MaterialsRepository } from './materials.repository.ts';
import { MaterialsService } from './materials.service.ts';
import { MaterialDeletionWorkflow } from './workflows/material-deletion.workflow.ts';
import { MaterialHistoryWorkflow } from './workflows/material-history.workflow.ts';

@Module({
  imports: [SourcesModule, PagesModule, NotesModule],
  controllers: [MaterialsController],
  providers: [
    MaterialsService,
    MaterialsRepository,
    WrittenExamAgent,
    MaterialDeletionWorkflow,
    MaterialHistoryWorkflow
  ],
  exports: [MaterialsService]
})
export class MaterialsModule {}
