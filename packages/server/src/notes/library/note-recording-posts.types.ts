import type { NoteId, ProjectId, SourceId } from '../../api/ids.ts';

export interface RecordingMessageInput {
  readonly requestId: string;
  readonly noteId: NoteId;
  readonly sourceId: SourceId;
  readonly projectId: ProjectId | null;
  readonly durationMs: number;
}
