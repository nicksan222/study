import { Module } from '@nestjs/common';

import { NotesController } from './notes.controller.ts';
import { NotesRepository } from './notes.repository.ts';
import { NotesService } from './notes.service.ts';
import { NoteDeletionWorkflow } from './workflows/note-deletion.workflow.ts';

@Module({
  controllers: [NotesController],
  providers: [NotesService, NotesRepository, NoteDeletionWorkflow],
  exports: [NotesService]
})
export class NotesModule {}
