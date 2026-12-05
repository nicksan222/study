import type { AttachMaterialInput } from '@study/server/api';

import type { Transaction } from '#core/database/database.service';
import type { citations, message_versions, messages, notes } from '#core/database/index';
import type { AgentRunOwner } from '#core/workflows/agent-progress.service';

import type { MessageId, NoteId, ProjectId, VersionId } from '../api/ids.ts';
import type { QuestionKind } from './entities/chat-message.entity.ts';

export type NoteRow = typeof notes.$inferSelect;

export type MessageRow = typeof messages.$inferSelect;

export type CitationRow = typeof citations.$inferSelect;

export type VersionRow = typeof message_versions.$inferSelect;

export type VersionInsert = typeof message_versions.$inferInsert;

export type ReplyExecution = AgentRunOwner & { eventId: string };

export type QuestionSnapshot = {
  text: string;
  manual: boolean;
  kind: QuestionKind | null;
  scheduled: boolean;
};

export type SectionTitleInput = { messageId: MessageId; expectedActiveVersionId: VersionId };

export type PublishSectionTitleInput = SectionTitleInput & { title: string };

export type SectionTitleSnapshot = {
  noteId: NoteId;
  text: string;
  title: string | null;
  requestEventIds: string[];
};

/** Links a material to a note inside the caller's transaction, as note merges require. */
export interface NoteMaterialLinks {
  attachInTransaction(tx: Transaction, input: AttachMaterialInput): unknown;
}

export type NewNote = {
  project: ProjectId | undefined;
  title: string;
  titleSource: 'user' | 'provisional';
};
