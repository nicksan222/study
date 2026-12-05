import type { MessageId, NoteId, ProjectId, RecordingId, SourceId } from '../api/ids.ts';
import type { RecordingPost } from './entities/recording.entity.ts';

export type RecordingPostSnapshot = RecordingPost & {
  readonly projectId: ProjectId | null;
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly durationMs: number;
};

export interface FinishRecordingPostInput {
  readonly requestId: string;
  readonly sourceId: SourceId;
  readonly messageId: MessageId;
}

export interface CopyRecordingsInput {
  readonly noteIds: readonly NoteId[];
  readonly targetNoteId: NoteId;
}

export interface RecordingCopy {
  readonly originalId: RecordingId;
  readonly copiedId: RecordingId;
}
