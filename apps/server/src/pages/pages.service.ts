import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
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
  ExactPageInput,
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
import { mergeRequestSchema, StudyError, transformKeySchema } from '@study/contracts';

import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import type { AgentRunOwner } from '../core/workflows/agent-progress.service.ts';
import { WorkflowRetirementService } from '../core/workflows/workflow-retirement.service.ts';
import { SourcesService } from '../sources/sources.service.ts';
import { WorkflowsService } from '../workflows/workflows.service.ts';
import { intentHash } from './decoders/intent.decoder.ts';
import { validatePageTransform } from './decoders/page-transform.decoder.ts';
import { PagesRepository } from './pages.repository.ts';
import type { PageStore } from './pages.repository.ts';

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

/**
 * Provided by the notes module as an alias of its service. Pages resolve it on demand so neither
 * module imports the other's module.
 */
export const PAGE_NOTE_WORK = Symbol('PAGE_NOTE_WORK');

/** Name of the workflow that generates authored pages. */
export const PAGE_TRANSFORM_WORKFLOW = 'pages.transform';

type PageResult = { page: Page; replayed: boolean };

/** Whether a generation event has lost ownership of its request: cancelled, superseded or published. */
export function transformInactive(
  request: Pick<TransformSnapshot, 'cancelled' | 'eventId' | 'resultVersionId'>,
  eventId: string
): boolean {
  return request.cancelled || request.eventId !== eventId || request.resultVersionId !== null;
}

/** Authored pages: library reads, editing, proposals, merges, generation and retirement. */
@Injectable()
export class PagesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: PagesRepository,
    private readonly outbox: OutboxService,
    private readonly workflows: WorkflowsService,
    private readonly sources: SourcesService,
    private readonly retirement: WorkflowRetirementService,
    private readonly modules: ModuleRef
  ) {}

  /** The notes coordination, or `unsupported` when no notes module is present. */
  notes(): NotePageWork {
    let notes: NotePageWork | undefined;

    try {
      notes = this.modules.get<NotePageWork>(PAGE_NOTE_WORK, { strict: false });
    } catch {
      notes = undefined;
    }

    if (!notes) throw new StudyError('unsupported', 'Note service is unavailable');

    return notes;
  }

  count(input: CountPagesInput): bigint {
    return this.read((store) => store.count(input));
  }

  merges(input: ListMergesInput): TransformSnapshot[] {
    return this.read((store) => {
      const pending: TransformSnapshot[] = [];
      let page: TransformSnapshot[];

      do {
        page = store.merges({ ...input, pending: true, offset: pending.length, limit: 1000 });
        pending.push(...page);
      } while (page.length === 1000);

      return [...pending, ...store.merges({ ...input, pending: false, offset: 0, limit: 3 })];
    });
  }

  merge(input: MergeRequest): TransformSnapshot {
    return this.write((tx) => {
      const value = mergeRequestSchema.parse(input);
      const store = this.repository.on(tx);
      const contextRequestId = `merge/${value.key}`;
      const existing = store.findTransform({ requestId: `document/${contextRequestId}` });
      const result = store.requestTransform({
        contextRequestId,
        title: value.title,
        operations: ['combine', 'deduplicate', 'structure'],
        noteId: null,
        instruction: value.instruction,
        merge: value
      });

      if (existing) return result.request;

      const context = this.mergeContextIn(tx, { requestId: result.request.id });

      for (const item of context.inputs) {
        const page = store.page(item.pageId!);

        if (
          page.headVersionId !== (item.input.kind === 'page' ? item.input.versionId : null) ||
          page.archivedAt !== null
        )
          throw new StudyError('invalid_input', 'Select current, active page versions');
      }

      this.emitRequested(tx, result.request);

      return result.request;
    });
  }

  async generateStudyNotes(input: StudyNotesRequest): Promise<TransformSnapshot> {
    return this.notes().generateStudyNotes(input);
  }

  async requestTransform(input: TransformRequest): Promise<TransformSnapshot> {
    return this.notes().requestPageTransform(input);
  }

  transform(input: TransformKey): TransformSnapshot {
    return this.read((store) => store.transform(input));
  }

  async cancelTransform(input: TransformKey): Promise<TransformSnapshot> {
    const request = this.write((tx) =>
      this.repository.on(tx).changeTransform({ ...input, cancel: true, errorKind: null })
    );

    if (request.resultVersionId === null)
      await this.workflows.cancelCorrelatedExecutions(request.id, PAGE_TRANSFORM_WORKFLOW);

    return request;
  }

  async retryTransform(input: RetryTransformInput): Promise<TransformSnapshot> {
    const request = this.transform(input);

    if (request.merge || request.studyNotes) return this.retryMerge(input);

    return this.notes().retryPageTransform(input);
  }

  updateMetadata(input: PageMetadataInput): Page {
    return this.write((tx) => this.repository.on(tx).updateMetadata(input));
  }

  proposal(input: ProposalKey): PageProposal {
    return this.read((store) => store.proposal(input));
  }

  async applyProposal(input: ApplyProposalInput): Promise<ProposalOutcome> {
    const notes = this.optionalNotes();

    if (notes) return notes.applyPageProposal(input);

    return this.write((tx) => {
      this.assertStandalone(tx, input, 'application');

      return this.proposalCommitted(tx, this.repository.on(tx).applyProposal(input));
    });
  }

  async keepProposal(input: KeepProposalInput): Promise<ProposalOutcome> {
    const notes = this.optionalNotes();

    if (notes) return notes.keepPageProposal(input);

    return this.write((tx) => {
      this.assertStandalone(tx, input, 'retention');

      return this.proposalCommitted(tx, this.repository.on(tx).keepProposal(input));
    });
  }

  create(input: CreatePageInput): Page {
    return this.write((tx) => this.createInTransaction(tx, input));
  }

  get(input: PageKey): Page {
    return this.database.read((tx) => this.pageInTransaction(tx, input));
  }

  list(input: ListPagesInput): PageList {
    return this.read((store) => store.pages(input));
  }

  version(input: VersionKey): PageVersion {
    return this.read((store) => store.version(input.id));
  }

  versions(input: ListVersionsInput): PageVersionPage {
    return this.read((store) => store.versions(input));
  }

  save(input: SavePageInput): EditOutcome {
    return this.write((tx) => this.edited(tx, this.repository.on(tx).save(input)));
  }

  restore(input: RestorePageInput): EditOutcome {
    return this.write((tx) => this.edited(tx, this.repository.on(tx).restore(input)));
  }

  copySource(input: SourceCopyInput): Page {
    return this.write((tx) => {
      this.sources.extractionInTransaction(tx, input);

      return this.created(tx, this.repository.on(tx).copySource(input));
    });
  }

  archive(input: ArchivePageInput): Page {
    return this.write((tx) => this.repository.on(tx).archive(input));
  }

  attach(input: PageLink): void {
    this.write((tx) => this.attachInTransaction(tx, input));
  }

  previewHistory(input: PageHistoryInput): RetirementPreview {
    return this.read((store) =>
      store.preview(input.pageId, input.keepLatest, false, input.versionId)
    );
  }

  async retireHistory(input: RetirePageHistoryInput): Promise<RetirementPreview> {
    return this.retireBodies((store) => ({
      preview: store.preview(input.pageId, input.keepLatest, false, input.versionId),
      retire: () =>
        store.retire(input.pageId, input.keepLatest, input.token, false, input.versionId)
    }));
  }

  previewDeletion(input: PageKey): RetirementPreview {
    return this.read((store) => store.preview(input.id, 0, true));
  }

  async delete(input: DeletePageInput): Promise<void> {
    await this.retireBodies((store) => ({
      preview: store.preview(input.pageId, 0, true),
      retire: () => store.retire(input.pageId, 0, input.token, true)
    }));
  }

  saveInNote(noteId: NoteId, input: SavePageInput): EditOutcome {
    return this.write((tx) => {
      const store = this.repository.on(tx);

      store.assertInNote({ noteId, id: input.pageId });
      store.page(input.pageId);

      return this.edited(tx, store.save(input));
    });
  }

  attachProject(input: PageProjectLink): void {
    this.write((tx) => this.repository.on(tx).attachProject(input));
  }

  detachProject(input: PageProjectLink): void {
    this.write((tx) => this.repository.on(tx).detachProject(input));
  }

  detach(input: PageLink): void {
    this.write((tx) => this.repository.on(tx).detach(input));
  }

  mergeContext(input: TransformKey): PageTransformContext {
    return this.database.read((tx) => this.mergeContextIn(tx, input));
  }

  /** With `owner`, publishes only while that workflow step still owns its run. */
  publishMerge(input: TransformPublication, owner?: AgentRunOwner): PageVersionId {
    return this.write((tx) => {
      if (owner) this.retirement.assertActive(tx, owner);

      const request = this.repository.on(tx).transform(input);

      if (!request.merge) throw new StudyError('invalid_input', 'Not a page merge');

      return this.publishTransformInTransaction(
        tx,
        request.resultVersionId === null ? this.mergeContextIn(tx, input) : undefined,
        input
      );
    });
  }

  retryMerge(input: TransformRetry): TransformSnapshot {
    return this.write((tx) => {
      const request = this.repository.on(tx).transform(input);

      if (!request.merge && !request.studyNotes)
        throw new StudyError('invalid_input', 'Not a standalone generation');

      return this.retryTransformInTransaction(tx, input);
    });
  }

  failTransform(input: TransformFailure): void {
    this.write((tx) => {
      const store = this.repository.on(tx);

      if (transformInactive(store.transform(input), input.eventId)) return;

      store.changeTransform({ ...input, cancel: false });
      this.outbox.emit(tx, {
        type: 'PageGenerationFailed',
        eventId: `document-failed/${input.eventId}`,
        causationId: input.eventId,
        correlationId: input.requestId,
        inputVersion: 1,
        depth: 1,
        requestId: input.requestId,
        generationEventId: input.eventId,
        errorKind: input.errorKind ?? 'internal'
      });
    });
  }

  createGenerated(input: CreateGeneratedPageInput): CreateGeneratedOutcome {
    return this.write((tx) => this.repository.on(tx).createGenerated(input));
  }

  prepareNoteRetirement(
    tx: Transaction,
    input: { noteId: NoteId; contextIds: readonly string[] }
  ): string[] {
    return this.repository.on(tx).retireNoteRequests(input);
  }

  validateBackup(tx: Transaction): boolean {
    return this.repository.on(tx).validateBackup();
  }

  findProposalReceiptInTransaction(
    tx: Transaction,
    input: ProposalReceiptQuery
  ): ProposalOutcome | null {
    return this.repository.on(tx).findProposalReceipt(input) ?? null;
  }

  applyProposalInTransaction(
    tx: Transaction,
    input: ApplyProposalInput,
    relevantValid: boolean
  ): ProposalOutcome {
    return this.proposalCommitted(
      tx,
      this.repository.on(tx).applyProposal({ ...input, relevantValid })
    );
  }

  keepProposalInTransaction(tx: Transaction, input: KeepProposalInput): ProposalOutcome {
    return this.proposalCommitted(tx, this.repository.on(tx).keepProposal(input));
  }

  findTransformInTransaction(tx: Transaction, input: TransformKey): TransformSnapshot | null {
    return this.repository.on(tx).findTransform(input);
  }

  wholeDocumentExcerpts(document: Document): WholeDocumentExcerpt[] {
    return document.blocks.flatMap((block, blockOrdinal) =>
      block.text.trim()
        ? [
            {
              blockId: block.id,
              blockOrdinal,
              start: 0,
              end: block.text.length,
              text: block.text,
              anchor: block.anchor,
              content: block.content
            }
          ]
        : []
    );
  }

  requestStudyNotesInTransaction(
    tx: Transaction,
    input: StudyNotesRequest
  ): { created: boolean; request: TransformSnapshot } {
    const result = this.repository.on(tx).requestTransform({
      contextRequestId: `study-notes/${input.key}`,
      noteId: null,
      title: input.title,
      instruction: input.instruction,
      operations: ['summarize', 'structure'],
      studyNotes: input
    });

    if (result.created) this.emitRequested(tx, result.request);

    return result;
  }

  requestTransformInTransaction(
    tx: Transaction,
    context: PageTransformContext,
    input: TransformRequest
  ): TransformSnapshot {
    if (context.requestId !== input.contextRequestId)
      throw new StudyError('invalid_input', 'Captured context mismatch');

    if (
      input.editTargetVersionId !== undefined &&
      !context.inputs.some(
        (item) =>
          item.input.kind === 'page' &&
          item.input.versionId === input.editTargetVersionId &&
          item.scope.kind === 'document'
      )
    )
      throw new StudyError('invalid_input', 'Proposals require a captured whole authored version');

    const result = this.repository
      .on(tx)
      .requestTransform({ ...input, noteId: context.noteId, instruction: context.instruction });

    if (result.created) this.emitRequested(tx, result.request);

    return result.request;
  }

  publishTransformInTransaction(
    tx: Transaction,
    context: PageTransformContext | undefined,
    input: TransformPublication
  ): PageVersionId {
    const store = this.repository.on(tx);
    const request = store.transform(input);

    if (request.cancelled || request.eventId !== input.generationEventId)
      throw new StudyError('cancelled', 'Page generation is inactive');

    if (request.resultVersionId !== null) {
      store.finishTransform({ ...input, versionId: request.resultVersionId });

      return request.resultVersionId;
    }

    if (
      !context ||
      context.requestId !== request.contextRequestId ||
      context.instruction !== request.instruction
    )
      throw new StudyError('not_found', 'Captured page inputs are unavailable');

    this.validateMergeInputs(store, request);
    validatePageTransform(context, input, request.editTargetVersionId);

    const versionId = this.publishGeneratedVersion(store, request, context, input);

    if (request.merge)
      for (const id of request.merge.versions)
        store.archive({ id: store.version(id).pageId, archived: true });

    store.finishTransform({ ...input, versionId });
    this.outbox.emit(tx, {
      type: 'PagePublished',
      eventId: `published/${request.id}`,
      causationId: input.generationEventId,
      correlationId: request.id,
      inputVersion: 1,
      depth: 1,
      versionId
    });

    return versionId;
  }

  private publishGeneratedVersion(
    store: PageStore,
    request: TransformSnapshot,
    context: PageTransformContext,
    input: TransformPublication
  ): PageVersionId {
    const common = publicationContent(request, context, input);

    if (request.editTargetVersionId !== undefined) {
      const base = store.version(request.editTargetVersionId);

      return store.proposeGenerated({
        ...common,
        pageId: base.pageId,
        expectedVersionId: base.id,
        key: `transform:${intentHash(transformKeySchema, input)}`
      }).proposedVersionId;
    }

    return store.createGenerated({
      ...common,
      title: request.title,
      noteId: context.noteId ?? undefined,
      projectId: request.studyNotes?.projectId ?? request.merge?.projectId
    }).version.id;
  }

  retryTransformInTransaction(tx: Transaction, input: TransformRetry): TransformSnapshot {
    const store = this.repository.on(tx);
    const existing = store.transform(input);

    if (existing.cancelled) throw new StudyError('cancelled', 'Page generation is cancelled');

    if (existing.resultVersionId !== null || existing.eventId === input.retryId) return existing;

    const request = store.changeTransform({
      ...input,
      eventId: input.retryId,
      cancel: false,
      errorKind: null
    });

    this.emitRequested(tx, request);

    return request;
  }

  transformInTransaction(tx: Transaction, input: TransformKey): TransformSnapshot {
    return this.repository.on(tx).transform(input);
  }

  createInTransaction(tx: Transaction, input: CreatePageInput): Page {
    return this.created(tx, this.repository.on(tx).createResult(input));
  }

  pageInTransaction(tx: Transaction, input: PageKey): Page {
    const store = this.repository.on(tx);

    store.assertInNote(input);

    return store.page(input.id);
  }

  versionInTransaction(tx: Transaction, id: PageVersionId): PageVersion {
    return this.repository.on(tx).version(id);
  }

  archiveNoteInTransaction(tx: Transaction, input: PageLink & { archivedAt: bigint | null }): void {
    this.repository.on(tx).archiveNote(input);
  }

  attachInTransaction(tx: Transaction, input: PageLink): void {
    this.repository.on(tx).attach(input);
  }

  private optionalNotes(): NotePageWork | undefined {
    try {
      return this.notes();
    } catch (error) {
      if (error instanceof StudyError && error.kind === 'unsupported') return undefined;

      throw error;
    }
  }

  private read<T>(work: (store: PageStore) => T): T {
    return this.database.read((tx) => work(this.repository.on(tx)));
  }

  private write<T>(work: (tx: Transaction) => T): T {
    return this.database.transaction(['pages'] as const, work);
  }

  private mergeContextIn(tx: Transaction, input: TransformKey): PageTransformContext {
    const store = this.repository.on(tx);
    const request = store.transform(input);

    if (!request.merge) throw new StudyError('invalid_input', 'Not a page merge');

    const inputs = request.merge.versions.map((id) => {
      const version = store.version(id);
      const page = store.page(version.pageId);

      if (version.status !== 'published')
        throw new StudyError('invalid_input', 'Merge requires published pages');

      const excerpts = this.wholeDocumentExcerpts(version.document);

      if (!excerpts.length) throw new StudyError('invalid_input', 'Merge input has no text');

      return {
        input: { kind: 'page' as const, versionId: id },
        scope: { kind: 'document' as const },
        snapshotId: version.snapshotId,
        pageId: version.pageId,
        name: page.title,
        document: version.document,
        excerpts
      };
    });

    if (new Set(inputs.map((item) => item.pageId)).size !== inputs.length)
      throw new StudyError('invalid_input', 'Select distinct pages');

    const size = inputs.reduce(
      (total, item) =>
        total +
        JSON.stringify(item.document, (_, value: unknown) =>
          typeof value === 'bigint' ? String(value) : value
        ).length,
      0
    );

    if (size > 200000) throw new StudyError('invalid_input', 'Selected pages exceed merge limits');

    return {
      requestId: request.contextRequestId,
      noteId: null,
      intentKey: request.merge.key,
      instruction: request.instruction,
      preferences: { language: request.merge.language },
      selectionRevision: 0n,
      inputs,
      messages: [],
      excludedMessages: 0
    };
  }

  private validateMergeInputs(store: PageStore, request: TransformSnapshot) {
    if (!request.merge) return;

    for (const id of request.merge.versions) {
      const page = store.page(store.version(id).pageId);

      if (page.headVersionId !== id || page.archivedAt !== null)
        throw new StudyError('invalid_input', 'A selected page changed during the merge');
    }
  }

  /** Note-owned proposals go through notes, which coordinate their captured context. */
  private assertStandalone(
    tx: Transaction,
    input: ProposalKey,
    action: 'application' | 'retention'
  ) {
    if (this.repository.on(tx).findTransform(input))
      throw new StudyError(
        'unsupported',
        `Note proposal ${action} requires captured context coordination`
      );
  }

  /** Retires bodies and their generation runs in one transaction, then stops the runs. */
  private async retireBodies<T>(
    plan: (store: PageStore) => { preview: RetirementPreview; retire: () => T }
  ): Promise<T> {
    const { executions, result } = this.write((tx) => {
      const { preview, retire } = plan(this.repository.on(tx));
      const correlations = this.repository.on(tx).bodyCorrelations(preview.versionIds);
      const runs = this.workflows.retireCorrelations(tx, correlations, [
        'PageGenerationRequested',
        'PageGenerationFailed'
      ]);

      this.workflows.scrubRetiredCorrelations(tx, correlations);

      return { executions: runs, result: retire() };
    });

    await this.workflows.interruptRetiredExecutions(executions);

    return result;
  }

  private emitRequested(tx: Transaction, request: TransformSnapshot) {
    this.outbox.emit(tx, {
      type: 'PageGenerationRequested',
      eventId: request.eventId,
      causationId: null,
      correlationId: request.id,
      inputVersion: 1,
      depth: 0,
      requestId: request.id
    });
  }

  private pagePublished(tx: Transaction, versionId: PageVersionId) {
    const eventId = crypto.randomUUID();

    this.outbox.emit(tx, {
      type: 'PagePublished',
      eventId,
      causationId: null,
      correlationId: eventId,
      inputVersion: 1,
      depth: 0,
      versionId
    });
  }

  private created(tx: Transaction, result: PageResult): Page {
    if (!result.replayed && result.page.version) this.pagePublished(tx, result.page.version.id);

    return result.page;
  }

  private edited(tx: Transaction, result: EditOutcome): EditOutcome {
    if (!result.replayed && result.outcome === 'saved')
      this.pagePublished(tx, result.submittedVersionId);

    return result;
  }

  private proposalCommitted(tx: Transaction, result: ProposalOutcome): ProposalOutcome {
    if (!result.replayed && result.resultVersionId !== null)
      this.pagePublished(tx, result.resultVersionId);

    return result;
  }
}

function publicationContent(
  request: TransformSnapshot,
  context: PageTransformContext,
  value: TransformPublication
) {
  const inputs: ExactPageInput[] = [
    ...context.inputs.map((item) => item.input),
    ...context.messages.map((message) => ({
      kind: 'message' as const,
      versionId: message.versionId
    }))
  ];

  return {
    requestId: request.id,
    document: value.document,
    inputs,
    citations: value.citations,
    operation: request.operations.includes('translate')
      ? ('translate' as const)
      : request.operations.includes('summarize')
        ? ('summarize' as const)
        : ('generate' as const),
    instruction: request.instruction || request.operations.join(', '),
    language: value.language ?? null
  };
}
