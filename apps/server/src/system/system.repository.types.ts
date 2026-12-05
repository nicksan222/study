import type {
  Anchor,
  ChunkId,
  MaterialId,
  MessageId,
  NoteId,
  PageId,
  ProjectId,
  QuizQuestionId,
  SearchKind,
  SourceId
} from '@study/contracts';

/** What a full-text match points at, before it is presented with its current title. */
export type Target =
  | { type: 'project'; id: ProjectId }
  | { type: 'note'; id: NoteId }
  | { type: 'source'; id: SourceId }
  | { type: 'message'; id: MessageId; noteId: NoteId }
  | { type: 'passage'; id: ChunkId; sourceId: SourceId; anchor: Anchor }
  | { type: 'page'; id: PageId }
  | { type: 'material'; id: MaterialId }
  | { type: 'question'; id: QuizQuestionId };

export type Match = { target: Target; text: string; rank: number };

export type SearchQuery = {
  readonly query: string;
  readonly kinds: readonly SearchKind[];
  readonly project: ProjectId | null;
  readonly limit: number;
};

export type Row = Record<string, unknown>;
