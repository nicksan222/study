import type {
  Anchor,
  ApplyProposalInput,
  BlockContent,
  BlockId,
  KeepProposalInput,
  Note,
  NoteId,
  Page,
  PageTransformContext,
  PageVersionId,
  ProposalOutcome,
  StudyNotesRequest,
  TransformKey,
  TransformPublication,
  TransformRequest,
  TransformSnapshot
} from '@study/contracts';

import type { AgentRunOwner } from '../core/workflows/agent-progress.service.ts';

export type WholeDocumentExcerpt = {
  blockId: BlockId;
  blockOrdinal: number;
  start: number;
  end: number;
  text: string;
  anchor: Anchor;
  content: BlockContent;
};

export type ProposalReceiptQuery =
  | (ApplyProposalInput & { operation: 'apply' })
  | (KeepProposalInput & { operation: 'keep' });

export type TransformRetry = { requestId: string; retryId: string };

export type TransformFailure = {
  requestId: string;
  eventId: string;
  errorKind: TransformSnapshot['errorKind'];
};

/** Note operations that coordinate captured note context for page generation and proposals. */
export interface NotePageWork {
  notebookNote(id: NoteId): Note;
  generateStudyNotes(input: StudyNotesRequest): TransformSnapshot | Promise<TransformSnapshot>;
  requestPageTransform(input: TransformRequest): TransformSnapshot | Promise<TransformSnapshot>;
  retryPageTransform(input: TransformRetry): TransformSnapshot | Promise<TransformSnapshot>;
  applyPageProposal(input: ApplyProposalInput): ProposalOutcome | Promise<ProposalOutcome>;
  keepPageProposal(input: KeepProposalInput): ProposalOutcome | Promise<ProposalOutcome>;
  pageTransformContext(input: TransformKey): PageTransformContext | Promise<PageTransformContext>;
  studyNotesContext(input: TransformKey): PageTransformContext | Promise<PageTransformContext>;
  publishPageTransform(
    input: TransformPublication,
    owner?: AgentRunOwner
  ): PageVersionId | Promise<PageVersionId>;
  publishStudyNotes(
    input: TransformPublication,
    owner?: AgentRunOwner
  ): PageVersionId | Promise<PageVersionId>;
}

export type PageResult = { page: Page; replayed: boolean };
