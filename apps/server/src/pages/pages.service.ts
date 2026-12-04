import { Injectable } from '@nestjs/common';
import type {
  Anchor,
  ApplyProposalInput,
  ArchivePageInput,
  BlockContent,
  BlockId,
  CountPagesInput,
  CreateGeneratedOutcome,
  CreateGeneratedPageInput,
  CreatePageInput,
  DeletePageInput,
  Document,
  EditOutcome,
  KeepProposalInput,
  ListMergesInput,
  ListPagesInput,
  ListVersionsInput,
  MergeRequest,
  NoteId,
  Page,
  PageHistoryInput,
  PageKey,
  PageLink,
  PageList,
  PageMetadataInput,
  PageProjectLink,
  PageProposal,
  PageTransformContext,
  PageVersion,
  PageVersionId,
  PageVersionPage,
  ProposalKey,
  ProposalOutcome,
  RestorePageInput,
  RetirePageHistoryInput,
  RetirementPreview,
  RetryTransformInput,
  SavePageInput,
  SourceCopyInput,
  StudyNotesRequest,
  TransformKey,
  TransformPublication,
  TransformRequest,
  TransformSnapshot,
  VersionKey
} from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';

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

@Injectable()
export class PagesService {
  count(_input: CountPagesInput): bigint {
    throw new Error('Not implemented');
  }

  merges(_input: ListMergesInput): TransformSnapshot[] {
    throw new Error('Not implemented');
  }

  merge(_input: MergeRequest): TransformSnapshot {
    throw new Error('Not implemented');
  }

  generateStudyNotes(_input: StudyNotesRequest): Promise<TransformSnapshot> {
    throw new Error('Not implemented');
  }

  requestTransform(_input: TransformRequest): Promise<TransformSnapshot> {
    throw new Error('Not implemented');
  }

  transform(_input: TransformKey): TransformSnapshot {
    throw new Error('Not implemented');
  }

  cancelTransform(_input: TransformKey): Promise<TransformSnapshot> {
    throw new Error('Not implemented');
  }

  retryTransform(_input: RetryTransformInput): Promise<TransformSnapshot> {
    throw new Error('Not implemented');
  }

  updateMetadata(_input: PageMetadataInput): Page {
    throw new Error('Not implemented');
  }

  proposal(_input: ProposalKey): PageProposal {
    throw new Error('Not implemented');
  }

  applyProposal(_input: ApplyProposalInput): ProposalOutcome {
    throw new Error('Not implemented');
  }

  keepProposal(_input: KeepProposalInput): ProposalOutcome {
    throw new Error('Not implemented');
  }

  create(_input: CreatePageInput): Page {
    throw new Error('Not implemented');
  }

  get(_input: PageKey): Page {
    throw new Error('Not implemented');
  }

  list(_input: ListPagesInput): PageList {
    throw new Error('Not implemented');
  }

  version(_input: VersionKey): PageVersion {
    throw new Error('Not implemented');
  }

  versions(_input: ListVersionsInput): PageVersionPage {
    throw new Error('Not implemented');
  }

  save(_input: SavePageInput): EditOutcome {
    throw new Error('Not implemented');
  }

  restore(_input: RestorePageInput): EditOutcome {
    throw new Error('Not implemented');
  }

  copySource(_input: SourceCopyInput): Page {
    throw new Error('Not implemented');
  }

  archive(_input: ArchivePageInput): Page {
    throw new Error('Not implemented');
  }

  attach(_input: PageLink): void {
    throw new Error('Not implemented');
  }

  previewHistory(_input: PageHistoryInput): RetirementPreview {
    throw new Error('Not implemented');
  }

  retireHistory(_input: RetirePageHistoryInput): Promise<RetirementPreview> {
    throw new Error('Not implemented');
  }

  previewDeletion(_input: PageKey): RetirementPreview {
    throw new Error('Not implemented');
  }

  delete(_input: DeletePageInput): Promise<void> {
    throw new Error('Not implemented');
  }

  saveInNote(_noteId: NoteId, _input: SavePageInput): EditOutcome {
    throw new Error('Not implemented');
  }

  attachProject(_input: PageProjectLink): void {
    throw new Error('Not implemented');
  }

  detachProject(_input: PageProjectLink): void {
    throw new Error('Not implemented');
  }

  detach(_input: PageLink): void {
    throw new Error('Not implemented');
  }

  mergeContext(_input: TransformKey): PageTransformContext {
    throw new Error('Not implemented');
  }

  publishMerge(_input: TransformPublication): PageVersionId {
    throw new Error('Not implemented');
  }

  retryMerge(_input: TransformRetry): TransformSnapshot {
    throw new Error('Not implemented');
  }

  failTransform(_input: TransformFailure): void {
    throw new Error('Not implemented');
  }

  createGenerated(_input: CreateGeneratedPageInput): CreateGeneratedOutcome {
    throw new Error('Not implemented');
  }

  prepareNoteRetirement(
    _tx: Transaction,
    _input: { noteId: NoteId; contextIds: readonly string[] }
  ): string[] {
    throw new Error('Not implemented');
  }

  validateBackup(_tx: Transaction): boolean {
    throw new Error('Not implemented');
  }

  findProposalReceiptInTransaction(
    _tx: Transaction,
    _input: ProposalReceiptQuery
  ): ProposalOutcome | null {
    throw new Error('Not implemented');
  }

  applyProposalInTransaction(
    _tx: Transaction,
    _input: ApplyProposalInput,
    _relevantValid: boolean
  ): ProposalOutcome {
    throw new Error('Not implemented');
  }

  keepProposalInTransaction(_tx: Transaction, _input: KeepProposalInput): ProposalOutcome {
    throw new Error('Not implemented');
  }

  findTransformInTransaction(_tx: Transaction, _input: TransformKey): TransformSnapshot | null {
    throw new Error('Not implemented');
  }

  wholeDocumentExcerpts(_document: Document): WholeDocumentExcerpt[] {
    throw new Error('Not implemented');
  }

  requestStudyNotesInTransaction(
    _tx: Transaction,
    _input: StudyNotesRequest
  ): { created: boolean; request: TransformSnapshot } {
    throw new Error('Not implemented');
  }

  requestTransformInTransaction(
    _tx: Transaction,
    _context: PageTransformContext,
    _input: TransformRequest
  ): TransformSnapshot {
    throw new Error('Not implemented');
  }

  publishTransformInTransaction(
    _tx: Transaction,
    _context: PageTransformContext | undefined,
    _input: TransformPublication
  ): PageVersionId {
    throw new Error('Not implemented');
  }

  retryTransformInTransaction(_tx: Transaction, _input: TransformRetry): TransformSnapshot {
    throw new Error('Not implemented');
  }

  transformInTransaction(_tx: Transaction, _input: TransformKey): TransformSnapshot {
    throw new Error('Not implemented');
  }

  createInTransaction(_tx: Transaction, _input: CreatePageInput): Page {
    throw new Error('Not implemented');
  }

  pageInTransaction(_tx: Transaction, _input: PageKey): Page {
    throw new Error('Not implemented');
  }

  versionInTransaction(_tx: Transaction, _id: PageVersionId): PageVersion {
    throw new Error('Not implemented');
  }

  archiveNoteInTransaction(
    _tx: Transaction,
    _input: PageLink & { archivedAt: bigint | null }
  ): void {
    throw new Error('Not implemented');
  }

  attachInTransaction(_tx: Transaction, _input: PageLink): void {
    throw new Error('Not implemented');
  }
}
