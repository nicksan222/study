import { Module } from '@nestjs/common';

import { CodeModule } from '#code';
import { PagesModule, PAGE_NOTE_WORK } from '#pages';
import { ProjectsModule } from '#projects';
import { RecordingsModule } from '#recordings';
import { SourcesModule } from '#sources';

import { NoteAssistantModule } from './assistant/note-assistant.module.ts';
import { AssistantCodeTools } from './assistant/tools/assistant-code.tool.ts';
import { AssistantNotesTools } from './assistant/tools/assistant-notes.tool.ts';
import { NotebookAssistantTools } from './assistant/tools/notebook-assistant.tool.ts';
import { NoteContextModule } from './context/note-context.module.ts';
import { NotePagesService } from './context/note-pages.service.ts';
import { NoteImportModule } from './import/note-import.module.ts';
import { NoteLibraryModule } from './library/note-library.module.ts';
import { NoteMessagesService } from './library/note-messages.service.ts';
import { NoteMetadataModule } from './metadata/note-metadata.module.ts';
import { NoteQuestionWorkflow } from './metadata/workflows/note-question.workflow.ts';
import { NotesController } from './notes.controller.ts';
import { NotesService } from './notes.service.ts';
import { NoteRepliesModule } from './replies/note-replies.module.ts';
import { NoteReplyWorkflow } from './replies/workflows/note-reply.workflow.ts';
import { RecordingPostWorkflow } from './workflows/recording-post.workflow.ts';

@Module({
  imports: [
    CodeModule,
    PagesModule,
    ProjectsModule,
    RecordingsModule,
    SourcesModule,
    NoteAssistantModule,
    NoteContextModule,
    NoteImportModule,
    NoteLibraryModule,
    NoteMetadataModule,
    NoteRepliesModule
  ],
  controllers: [NotesController],
  providers: [
    NotesService,
    NoteMessagesService,
    NoteQuestionWorkflow,
    NoteReplyWorkflow,
    RecordingPostWorkflow,
    AssistantCodeTools,
    AssistantNotesTools,
    NotebookAssistantTools,
    { provide: PAGE_NOTE_WORK, useExisting: NotePagesService }
  ],
  exports: [NotesService, NoteAssistantModule, NoteContextModule]
})
export class NotesModule {}
