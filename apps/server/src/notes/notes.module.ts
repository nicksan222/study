import { Module } from '@nestjs/common';

import { PagesModule } from '../pages/pages.module.ts';
import { PAGE_NOTE_WORK } from '../pages/pages.service.ts';
import { ProjectsModule } from '../projects/projects.module.ts';
import { SourcesModule } from '../sources/sources.module.ts';
import { ThemesModule } from '../themes/themes.module.ts';
import { WorkflowsModule } from '../workflows/workflows.module.ts';
import { NoteAssistantModule } from './assistant/note-assistant.module.ts';
import { AssistantNotesTools } from './assistant/tools/assistant-notes.tool.ts';
import { NotebookAssistantTools } from './assistant/tools/notebook-assistant.tool.ts';
import { NoteContextModule } from './context/note-context.module.ts';
import { NoteLibraryModule } from './library/note-library.module.ts';
import { NoteMessagesService } from './library/note-messages.service.ts';
import { NoteMetadataModule } from './metadata/note-metadata.module.ts';
import { NoteQuestionWorkflow } from './metadata/workflows/note-question.workflow.ts';
import { NotesController } from './notes.controller.ts';
import { NotesService } from './notes.service.ts';
import { ReplyAgent } from './replies/agents/reply.agent.ts';
import { RewriteAgent } from './replies/agents/rewrite.agent.ts';
import { NoteRepliesService } from './replies/note-replies.service.ts';
import { NoteReplyGenerationService } from './replies/note-reply-generation.service.ts';
import { ReplyAttachmentsWakeService } from './replies/reply-attachments-wake.service.ts';
import { ReplyCaptureRepository } from './replies/reply-capture.repository.ts';
import { NoteReplyWorkflow } from './replies/workflows/note-reply.workflow.ts';

@Module({
  imports: [
    PagesModule,
    ProjectsModule,
    SourcesModule,
    ThemesModule,
    WorkflowsModule,
    NoteAssistantModule,
    NoteContextModule,
    NoteLibraryModule,
    NoteMetadataModule
  ],
  controllers: [NotesController],
  providers: [
    NotesService,
    NoteMessagesService,
    NoteQuestionWorkflow,
    NoteRepliesService,
    NoteReplyGenerationService,
    NoteReplyWorkflow,
    ReplyAttachmentsWakeService,
    ReplyCaptureRepository,
    ReplyAgent,
    RewriteAgent,
    AssistantNotesTools,
    NotebookAssistantTools,
    { provide: PAGE_NOTE_WORK, useExisting: NotesService }
  ],
  exports: [NotesService, NoteAssistantModule, NoteContextModule]
})
export class NotesModule {}
