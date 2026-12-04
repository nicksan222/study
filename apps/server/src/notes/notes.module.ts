import { Module } from '@nestjs/common';

import { PagesModule } from '../pages/pages.module.ts';
import { SourcesModule } from '../sources/sources.module.ts';
import { WorkflowsModule } from '../workflows/workflows.module.ts';
import { NoteTitleAgent } from './agents/note-title.agent.ts';
import { QuestionClassificationAgent } from './agents/question-classification.agent.ts';
import { SectionTitleAgent } from './agents/section-title.agent.ts';
import { NoteAuthoringRepository } from './note-authoring.repository.ts';
import { NoteContextRepository } from './note-context.repository.ts';
import { NoteContextService } from './note-context.service.ts';
import { NoteOverviewService } from './note-overview.service.ts';
import { NoteQuestionsService } from './note-questions.service.ts';
import { NoteTitlesService } from './note-titles.service.ts';
import { NotesController } from './notes.controller.ts';
import { NotesRepository } from './notes.repository.ts';
import { NotesService } from './notes.service.ts';
import { SectionTitlesService } from './section-titles.service.ts';
import { NoteDeletionWorkflow } from './workflows/note-deletion.workflow.ts';
import { NoteQuestionWorkflow } from './workflows/note-question.workflow.ts';
import { NoteTitleWorkflow } from './workflows/note-title.workflow.ts';
import { SectionTitleWorkflow } from './workflows/section-title.workflow.ts';

@Module({
  imports: [PagesModule, SourcesModule, WorkflowsModule],
  controllers: [NotesController],
  providers: [
    NotesService,
    NotesRepository,
    NoteContextService,
    NoteContextRepository,
    NoteDeletionWorkflow,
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
    SectionTitleWorkflow
  ],
  exports: [NotesService, NoteContextService]
})
export class NotesModule {}
