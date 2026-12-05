import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';

import { NoteLibraryModule } from '../library/note-library.module.ts';
import { AssistantCompactionAgent } from './agents/assistant-compaction.agent.ts';
import { AssistantAgent } from './agents/assistant.agent.ts';
import { NoteAssistantAgent } from './agents/note-assistant.agent.ts';
import { AssistantRepliesService } from './assistant-replies.service.ts';
import { AssistantRuns } from './assistant-runs.service.ts';
import { AssistantToolInterceptor } from './assistant-tool.interceptor.ts';
import { NoteAssistantRepository } from './note-assistant.repository.ts';
import { NoteAssistantService } from './note-assistant.service.ts';

@Module({
  imports: [NoteLibraryModule],
  providers: [
    AssistantAgent,
    AssistantCompactionAgent,
    AssistantRepliesService,
    AssistantRuns,
    NoteAssistantAgent,
    NoteAssistantRepository,
    NoteAssistantService,
    { provide: APP_INTERCEPTOR, useClass: AssistantToolInterceptor }
  ],
  exports: [AssistantRepliesService, AssistantRuns, NoteAssistantService]
})
export class NoteAssistantModule {}
