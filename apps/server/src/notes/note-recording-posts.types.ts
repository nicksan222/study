import type { NoteId, ProjectId, SourceId } from '@study/contracts';

export interface RecordingMessageInput {
  readonly requestId: string;
  readonly noteId: NoteId;
  readonly sourceId: SourceId;
  readonly projectId: ProjectId | null;
  readonly durationMs: number;
}
