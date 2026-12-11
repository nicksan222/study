import type { AgentRunOwner } from '#core/workflows/agent-progress.service';

import type { SourcePublicationRequested } from '../api/events.ts';
import type { ContentSnapshotId, NoteId, ProjectId, SourceId } from '../api/ids.ts';
import type { Anchor, Document } from './entities/document.entity.ts';
import type { SourceKind } from './support/sniff.shared.ts';

export type RecordingImport = {
  requestId: string;
  projectId: ProjectId | null;
  noteId: NoteId;
  name: string;
  bytes: Uint8Array;
  durationMs: number;
};

export type SourceSnapshotKey = { id: SourceId; revision: number };

export type SourceSnapshot = {
  revision: number;
  bytes: Uint8Array;
  kind: SourceKind;
  mime: string;
  uri: string | null;
};

export type SourceDocument = { id: ContentSnapshotId; document: Document };

export type HistoricalDocumentKey = {
  id: ContentSnapshotId;
  sourceId: SourceId;
  projectId: ProjectId | null;
};

export type SourceDocumentPublication = {
  event: SourcePublicationRequested;
  document: Document;
  /** The workflow step publishing the document; a superseded attempt cannot commit. */
  owner?: AgentRunOwner;
};

export type ImportedSource = { name: string; bytes: Uint8Array; projectId: ProjectId | null };

/** A quoted passage of one block in an extraction the source owns. */
export type CitationEvidenceInput = {
  sourceId: SourceId;
  documentId: ContentSnapshotId;
  blockOrdinal: number;
  quote: string;
};

export type CitationEvidence = { sourceName: string; blockId: string; anchor: Anchor };
