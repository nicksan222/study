import { Module } from '@nestjs/common';

import { PagesModule } from '../../pages/pages.module.ts';
import { SourcesModule } from '../../sources/sources.module.ts';
import { NoteLibraryModule } from '../library/note-library.module.ts';
import {
  EnglishInstructionSuggestionAgent,
  EnglishTitleSuggestionAgent,
  ItalianInstructionSuggestionAgent,
  ItalianTitleSuggestionAgent
} from './agents/transform-suggestion.agent.ts';
import { NoteContextRepository } from './note-context.repository.ts';
import { NoteContextService } from './note-context.service.ts';
import { NotePagesService } from './note-pages.service.ts';
import { TransformSuggestionWorkflow } from './workflows/transform-suggestion.workflow.ts';

@Module({
  imports: [NoteLibraryModule, PagesModule, SourcesModule],
  providers: [
    NoteContextRepository,
    NoteContextService,
    NotePagesService,
    EnglishInstructionSuggestionAgent,
    EnglishTitleSuggestionAgent,
    ItalianInstructionSuggestionAgent,
    ItalianTitleSuggestionAgent,
    TransformSuggestionWorkflow
  ],
  exports: [NoteContextService, NotePagesService]
})
export class NoteContextModule {}
