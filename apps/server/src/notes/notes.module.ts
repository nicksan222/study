import { Module } from '@nestjs/common';

import { PagesModule } from '../pages/pages.module.ts';
import { PAGE_NOTE_WORK } from '../pages/pages.service.ts';
import { ProjectsModule } from '../projects/projects.module.ts';
import { SourcesModule } from '../sources/sources.module.ts';
import { ThemesModule } from '../themes/themes.module.ts';
import { WorkflowsModule } from '../workflows/workflows.module.ts';
import { AssistantCompactionAgent } from './agents/assistant-compaction.agent.ts';
import { AssistantAgent } from './agents/assistant.agent.ts';
import { NoteAssistantAgent } from './agents/note-assistant.agent.ts';
import { NoteTitleAgent } from './agents/note-title.agent.ts';
import { QuestionClassificationAgent } from './agents/question-classification.agent.ts';
import { ReplyAgent } from './agents/reply.agent.ts';
import { RewriteAgent } from './agents/rewrite.agent.ts';
import { SectionTitleAgent } from './agents/section-title.agent.ts';
import {
  EnglishInstructionSuggestionAgent,
  EnglishTitleSuggestionAgent,
  ItalianInstructionSuggestionAgent,
  ItalianTitleSuggestionAgent
} from './agents/transform-suggestion.agent.ts';
import { AssistantRepliesService } from './assistant-replies.service.ts';
import { NoteAssistantRepository } from './note-assistant.repository.ts';
import { NoteAssistantService } from './note-assistant.service.ts';
import { NoteAuthoringRepository } from './note-authoring.repository.ts';
import { NoteContextRepository } from './note-context.repository.ts';
import { NoteContextService } from './note-context.service.ts';
import { NoteDeletionService } from './note-deletion.service.ts';
import { NoteMergeRepository } from './note-merge.repository.ts';
import { NoteMessagesService } from './note-messages.service.ts';
import { NoteOverviewService } from './note-overview.service.ts';
import { NotePagesService } from './note-pages.service.ts';
import { NoteQuestionsService } from './note-questions.service.ts';
import { NoteRecordingPostsRepository } from './note-recording-posts.repository.ts';
import { NoteRepliesService } from './note-replies.service.ts';
import { NoteReplyGenerationService } from './note-reply-generation.service.ts';
import { NoteTitlesService } from './note-titles.service.ts';
import { NotebookBodyService } from './notebook-body.service.ts';
import { NotesController } from './notes.controller.ts';
import { NotesRepository } from './notes.repository.ts';
import { NotesService } from './notes.service.ts';
import { ReplyAttachmentsWakeService } from './reply-attachments-wake.service.ts';
import { ReplyCaptureRepository } from './reply-capture.repository.ts';
import { SectionTitlesService } from './section-titles.service.ts';
import { AssistantRuns, AssistantToolInterceptor } from './support/assistant-tool.ts';
import { AssistantNotesTools } from './tools/assistant-notes.tool.ts';
import { AssistantPagesTools } from './tools/assistant-pages.tool.ts';
import { AssistantSettingsTools } from './tools/assistant-settings.tool.ts';
import { AssistantSubjectsTools } from './tools/assistant-subjects.tool.ts';
import { AssistantThemesTools } from './tools/assistant-themes.tool.ts';
import { NotebookAssistantTools } from './tools/notebook-assistant.tool.ts';
import { NoteDeletionWorkflow } from './workflows/note-deletion.workflow.ts';
import { NoteQuestionWorkflow } from './workflows/note-question.workflow.ts';
import { NoteReplyWorkflow } from './workflows/note-reply.workflow.ts';
import { NoteTitleWorkflow } from './workflows/note-title.workflow.ts';
import { SectionTitleWorkflow } from './workflows/section-title.workflow.ts';
import { TransformSuggestionWorkflow } from './workflows/transform-suggestion.workflow.ts';

@Module({
  imports: [PagesModule, ProjectsModule, SourcesModule, ThemesModule, WorkflowsModule],
  controllers: [NotesController],
  providers: [
    NotesService,
    NotesRepository,
    ReplyCaptureRepository,
    NoteContextService,
    NoteContextRepository,
    NoteDeletionWorkflow,
    NoteDeletionService,
    NoteAuthoringRepository,
    NoteTitlesService,
    NoteQuestionsService,
    SectionTitlesService,
    NoteOverviewService,
    NoteTitleAgent,
    QuestionClassificationAgent,
    SectionTitleAgent,
    NoteTitleWorkflow,
    NoteQuestionWorkflow,
    NoteReplyWorkflow,
    NoteReplyGenerationService,
    ReplyAttachmentsWakeService,
    ReplyAgent,
    RewriteAgent,
    SectionTitleWorkflow,
    NoteAssistantService,
    NoteAssistantRepository,
    AssistantRepliesService,
    AssistantRuns,
    AssistantToolInterceptor,
    AssistantAgent,
    NoteAssistantAgent,
    AssistantCompactionAgent,
    AssistantNotesTools,
    AssistantPagesTools,
    AssistantSettingsTools,
    AssistantSubjectsTools,
    AssistantThemesTools,
    NotebookAssistantTools,
    NotePagesService,
    NoteRepliesService,
    NoteMergeRepository,
    NoteMessagesService,
    NotebookBodyService,
    NoteRecordingPostsRepository,
    EnglishTitleSuggestionAgent,
    ItalianTitleSuggestionAgent,
    EnglishInstructionSuggestionAgent,
    ItalianInstructionSuggestionAgent,
    TransformSuggestionWorkflow,
    { provide: PAGE_NOTE_WORK, useExisting: NotesService }
  ],
  exports: [NotesService, NoteContextService, AssistantRepliesService]
})
export class NotesModule {}
