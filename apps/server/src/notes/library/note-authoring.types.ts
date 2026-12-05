import type { note_reply_requests, note_run_contexts, workflowEvents } from '#core/database/index';

import type { NoteSummaries } from '../entities/note-summary.entity.ts';
import type { NoteWorkKind } from '../entities/note-work.entity.ts';
import type { MessageRow, VersionRow } from '../notes.types.ts';

export type QuestionVersion = { row: MessageRow; version: VersionRow };

export type SectionVersion = { message: MessageRow; version: VersionRow };

export type RunContextRow = typeof note_run_contexts.$inferSelect;

export type ReplyRequestRow = typeof note_reply_requests.$inferSelect;

export type StoredEventRow = typeof workflowEvents.$inferSelect;

export type WorkRow = {
  executionId: string;
  kind: NoteWorkKind;
  title: string | null;
  requestId: string;
};

export type SummaryRow = Omit<NoteSummaries['items'][number], 'excerpt' | 'running'> & {
  text: string | null;
};
