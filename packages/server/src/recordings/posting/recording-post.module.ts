import { Module } from '@nestjs/common';

import { NotesModule } from '../../notes/notes.module.ts';
import { SourcesModule } from '../../sources/sources.module.ts';
import { RecordingsModule } from '../recordings.module.ts';
import { RecordingPostWorkflow } from '../workflows/recording-post.workflow.ts';

@Module({
  imports: [RecordingsModule, NotesModule, SourcesModule],
  providers: [RecordingPostWorkflow]
})
export class RecordingPostModule {}
