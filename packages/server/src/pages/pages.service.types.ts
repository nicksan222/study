import type { Anchor, BlockContent, BlockId, Note } from '@study/server/api';

import type { AgentRunOwner } from '#core/workflows/agent-progress.service';

import type { NoteId, PageVersionId } from '../api/ids.ts';
import type { ApplyProposalInput, KeepProposalInput } from './dto/apply-proposal.dto.ts';
import type { TransformPublication } from './dto/publish-transform.dto.ts';
import type {
  StudyNotesRequest,
  TransformKey,
  TransformRequest
} from './dto/transform-page.dto.ts';
import type { ProposalOutcome } from './entities/page-proposal.entity.ts';
import type { PageTransformContext, TransformSnapshot } from './entities/page-transform.entity.ts';
import type { Page } from './entities/page.entity.ts';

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
  notebookNote(id: NoteId): Promise<Note>;
  generateStudyNotes(input: StudyNotesRequest): Promise<TransformSnapshot>;
  requestPageTransform(input: TransformRequest): Promise<TransformSnapshot>;
  retryPageTransform(input: TransformRetry): Promise<TransformSnapshot>;
  applyPageProposal(input: ApplyProposalInput): Promise<ProposalOutcome>;
  keepPageProposal(input: KeepProposalInput): Promise<ProposalOutcome>;
  pageTransformContext(input: TransformKey): Promise<PageTransformContext>;
  studyNotesContext(input: TransformKey): Promise<PageTransformContext>;
  publishPageTransform(input: TransformPublication, owner?: AgentRunOwner): Promise<PageVersionId>;
  publishStudyNotes(input: TransformPublication, owner?: AgentRunOwner): Promise<PageVersionId>;
}

export type PageResult = { page: Page; replayed: boolean };
