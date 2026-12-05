import type {
  MessageId,
  NoteContextIntent,
  PageId,
  PartId,
  ResolvedSelection,
  SourceId
} from '@study/contracts';

import type { note_run_contexts } from '../../core/database/index.ts';

export type ContextRow = typeof note_run_contexts.$inferSelect;

export interface NoteMembership {
  pages: PageId[];
  sources: SourceId[];
  deferredSourceIds: SourceId[];
}

export interface HistoryPolicy {
  pendingAssistant?: 'omit';
  bounded?: boolean;
  authoredOnly?: boolean;
}

export interface CaptureInput extends NoteContextIntent {
  requestId: string;
  authoredOnly?: boolean;
  inputs: ResolvedSelection[];
}

export interface ActiveScope {
  throughMessageId?: MessageId;
  threadRoot?: PartId;
  deferPendingAttachments?: boolean;
}
