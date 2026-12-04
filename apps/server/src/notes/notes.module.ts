import { Module } from '@nestjs/common';

import { PagesModule } from '../pages/pages.module.ts';
import { SourcesModule } from '../sources/sources.module.ts';
import { WorkflowsModule } from '../workflows/workflows.module.ts';
import { NoteTitleAgent } from './authoring/agents/note-title.agent.ts';
import { QuestionClassificationAgent } from './authoring/agents/question-classification.agent.ts';
import { SectionTitleAgent } from './authoring/agents/section-title.agent.ts';
import { AuthoringRepository } from './authoring/authoring.repository.ts';
import { NoteOverviewService } from './authoring/note-overview.service.ts';
import { NoteQuestionsService } from './authoring/note-questions.service.ts';
import { NoteTitlesService } from './authoring/note-titles.service.ts';
import { SectionTitlesService } from './authoring/section-titles.service.ts';
import { NoteQuestionWorkflow } from './authoring/workflows/note-question.workflow.ts';
import { NoteTitleWorkflow } from './authoring/workflows/note-title.workflow.ts';
import { SectionTitleWorkflow } from './authoring/workflows/section-title.workflow.ts';
import { NoteContextRepository } from './context/note-context.repository.ts';
import { NoteContextService } from './context/note-context.service.ts';
import { NotesController } from './notes.controller.ts';
import { NotesRepository } from './notes.repository.ts';
import { NotesService } from './notes.service.ts';
import { NoteDeletionWorkflow } from './workflows/note-deletion.workflow.ts';

@Module({
  imports: [PagesModule, SourcesModule, WorkflowsModule],
  controllers: [NotesController],
  providers: [
    NotesService,
    NotesRepository,
    NoteContextService,
    NoteContextRepository,
    NoteDeletionWorkflow,
    AuthoringRepository,
    NoteTitlesService,
    NoteQuestionsService,
    SectionTitlesService,
    NoteOverviewService,
    NoteTitleAgent,
    QuestionClassificationAgent,
    SectionTitleAgent,
    NoteTitleWorkflow,
    NoteQuestionWorkflow,
    SectionTitleWorkflow
  ],
  exports: [NotesService, NoteContextService]
})
export class NotesModule {}
