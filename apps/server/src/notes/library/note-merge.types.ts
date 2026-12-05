import type {
  MaterialId,
  MessageId,
  NoteId,
  PageId,
  PartId,
  SourceId,
  VersionId
} from '@study/contracts';

import type { RecordingCopy } from '../../recordings/recordings.service.types.ts';

export type Copies = {
  messages: Map<MessageId, MessageId>;
  versions: Map<VersionId, VersionId>;
  parts: Map<PartId, PartId>;
};

export type MergedLinks = {
  pages: { id: PageId; archivedAt: bigint | null }[];
  sources: { id: SourceId; archivedAt: bigint | null }[];
  materials: MaterialId[];
};

export type MessageCopyInput = {
  noteIds: readonly NoteId[];
  targetNoteId: NoteId;
  recordingCopies: readonly RecordingCopy[];
};
