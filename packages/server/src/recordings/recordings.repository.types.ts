import type { NoteId, ProjectId, RecordingId } from '#api/ids';
import type { recording_posts, recordings } from '#schema';

export type RecordingRow = typeof recordings.$inferSelect;

export type PostRow = typeof recording_posts.$inferSelect;

export interface CapturedPost {
  readonly requestId: string;
  readonly recordingId: RecordingId;
  readonly noteId: NoteId;
  readonly projectId: ProjectId | null;
  readonly name: string;
  readonly wav: Uint8Array;
  readonly durationMs: bigint;
  readonly createdAt: bigint;
}
