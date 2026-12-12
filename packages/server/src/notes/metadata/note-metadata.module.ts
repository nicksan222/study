import { Module } from '@nestjs/common';

import { WorkflowsModule } from '../../workflows/workflows.module.ts';
import { NoteContextModule } from '../context/note-context.module.ts';
import { NoteLibraryModule } from '../library/note-library.module.ts';
import { NoteTitleAgent } from './agents/note-title.agent.ts';
import { QuestionClassificationAgent } from './agents/question-classification.agent.ts';
import { SectionTitleAgent } from './agents/section-title.agent.ts';
import { NoteOverviewService } from './note-overview.service.ts';
import { NoteQuestionsService } from './note-questions.service.ts';
import { NoteTitlesService } from './note-titles.service.ts';
import { SectionTitlesService } from './section-titles.service.ts';
import { NoteTitleWorkflow } from './workflows/note-title.workflow.ts';
import { SectionTitleWorkflow } from './workflows/section-title.workflow.ts';

@Module({
  imports: [NoteContextModule, NoteLibraryModule, WorkflowsModule],
  providers: [
    NoteOverviewService,
    NoteQuestionsService,
    NoteTitlesService,
    SectionTitlesService,
    NoteTitleAgent,
    QuestionClassificationAgent,
    SectionTitleAgent,
    NoteTitleWorkflow,
    SectionTitleWorkflow
  ],
  exports: [NoteOverviewService, NoteQuestionsService, NoteTitlesService, SectionTitlesService]
})
export class NoteMetadataModule {}
