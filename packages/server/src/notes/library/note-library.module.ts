import { Module } from '@nestjs/common';

import { NotesRepository } from '../notes.repository.ts';
import { NoteAuthoringRepository } from './note-authoring.repository.ts';
import { NoteBackupService } from './note-backup.service.ts';
import { NoteDeletionService } from './note-deletion.service.ts';
import { NoteMergeRepository } from './note-merge.repository.ts';
import { NoteRecordingPostsRepository } from './note-recording-posts.repository.ts';
import { NotebookBodyService } from './notebook-body.service.ts';
import { NoteDeletionWorkflow } from './workflows/note-deletion.workflow.ts';

@Module({
  providers: [
    NotesRepository,
    NoteAuthoringRepository,
    NoteBackupService,
    NoteDeletionService,
    NoteDeletionWorkflow,
    NoteMergeRepository,
    NoteRecordingPostsRepository,
    NotebookBodyService
  ],
  exports: [
    NotesRepository,
    NoteAuthoringRepository,
    NoteDeletionService,
    NoteMergeRepository,
    NoteRecordingPostsRepository,
    NotebookBodyService
  ]
})
export class NoteLibraryModule {}
