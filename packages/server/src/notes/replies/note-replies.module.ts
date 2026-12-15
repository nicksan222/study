import { Module } from '@nestjs/common';

import { SourcesModule } from '../../sources/sources.module.ts';
import { WorkflowsModule } from '../../workflows/workflows.module.ts';
import { NoteAssistantModule } from '../assistant/note-assistant.module.ts';
import { NoteContextModule } from '../context/note-context.module.ts';
import { NoteLibraryModule } from '../library/note-library.module.ts';
import { NoteMetadataModule } from '../metadata/note-metadata.module.ts';
import { ReplyAgent } from './agents/reply.agent.ts';
import { RewriteAgent } from './agents/rewrite.agent.ts';
import { NoteRepliesService } from './note-replies.service.ts';
import { NoteReplyGenerationService } from './note-reply-generation.service.ts';
import { ReplyAttachmentsWakeService } from './reply-attachments-wake.service.ts';
import { ReplyAttachmentsRepository } from './reply-attachments.repository.ts';
import { ReplyCaptureRepository } from './reply-capture.repository.ts';
import { ReplyPublicationRepository } from './reply-publication.repository.ts';
import { ReplyStateRepository } from './reply-state.repository.ts';

@Module({
  imports: [
    NoteAssistantModule,
    NoteContextModule,
    NoteLibraryModule,
    NoteMetadataModule,
    SourcesModule,
    WorkflowsModule
  ],
  providers: [
    NoteRepliesService,
    NoteReplyGenerationService,
    ReplyAttachmentsRepository,
    ReplyAttachmentsWakeService,
    ReplyCaptureRepository,
    ReplyPublicationRepository,
    ReplyStateRepository,
    ReplyAgent,
    RewriteAgent
  ],
  exports: [NoteRepliesService, NoteReplyGenerationService, ReplyStateRepository]
})
export class NoteRepliesModule {}
