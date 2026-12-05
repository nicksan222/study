import { Module } from '@nestjs/common';

import { NotesModule } from '../notes/notes.module.ts';
import { SourcesModule } from '../sources/sources.module.ts';
import { RecordingsController } from './recordings.controller.ts';
import { RecordingsRepository } from './recordings.repository.ts';
import { RecordingsService } from './recordings.service.ts';
import { RecordingPostWorkflow } from './workflows/recording-post.workflow.ts';

@Module({
  imports: [NotesModule, SourcesModule],
  controllers: [RecordingsController],
  providers: [RecordingsService, RecordingsRepository, RecordingPostWorkflow],
  exports: [RecordingsService]
})
export class RecordingsModule {}
