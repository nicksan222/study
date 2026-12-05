import type { sources } from '#core/database/index';

import type { NoteId, ProjectId, SourceId } from '../api/ids.ts';
import type { Document } from './entities/document.entity.ts';
import type { SourceKind, SourceOrigin } from './support/sniff.shared.ts';

export interface NewSource {
  readonly name: string;
  readonly kind: SourceKind;
  readonly mime: string;
  readonly origin: SourceOrigin;
  readonly projectId: ProjectId | null;
  readonly uri: string | null;
  readonly bytes: Uint8Array;
  readonly requestId: string;
}

export interface SourceReplacement {
  readonly id: SourceId;
  readonly expectedRevision: number;
  readonly requestId: string;
  readonly bytes: Uint8Array;
  readonly name: string;
  readonly kind: SourceKind;
  readonly mime: string;
}

export interface SourcePublication {
  readonly id: SourceId;
  readonly expectedRevision: number;
  readonly requestId: string;
  readonly document: Document;
}

export interface RecordingReceipt {
  readonly sourceId: SourceId;
  readonly hash: Uint8Array;
}

export interface RecordingReceiptInput {
  readonly requestId: string;
  readonly projectId: ProjectId | null;
  readonly noteId: NoteId;
  readonly sourceId: SourceId;
  readonly hash: Uint8Array;
  readonly durationMs: number;
}

export type SourceRow = typeof sources.$inferSelect & { project: { name: string } | null };
