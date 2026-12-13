import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { Document } from '@study/server/api';

import { BackupParticipant } from '#core/backups/backup-participant.decorator';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { optionalProvider } from '#core/di/optional-provider';
import { OutboxService } from '#core/outbox/outbox.service';
import type { AgentRunOwner } from '#core/workflows/agent-progress.service';
import { WorkflowRetirementService } from '#core/workflows/workflow-retirement.service';

import type { NoteId, PageVersionId } from '../api/ids.ts';
import { SourcesService } from '../sources/sources.service.ts';
import { WorkflowsService } from '../workflows/workflows.service.ts';
import { intentHash } from './decoders/intent.decoder.ts';
import type {
  ApplyProposalInput,
  KeepProposalInput,
  ProposalKey
} from './dto/apply-proposal.dto.ts';
import type {
  CreateGeneratedPageInput,
  CreatePageInput,
  SourceCopyInput
} from './dto/create-page.dto.ts';
import type {
  CountPagesInput,
  ListMergesInput,
  ListPagesInput,
  ListVersionsInput
} from './dto/list-pages.dto.ts';
import type {
  ArchivePageInput,
  PageKey,
  PageLink,
  PageMetadataInput,
  PageProjectLink,
  VersionKey
} from './dto/page-inputs.dto.ts';
import type { TransformPublication } from './dto/publish-transform.dto.ts';
import type { RestorePageInput, SavePageInput } from './dto/save-page.dto.ts';
import type {
  MergeRequest,
  RetryTransformInput,
  StudyNotesRequest,
  TransformKey,
  TransformRequest
} from './dto/transform-page.dto.ts';
import { mergeRequestSchema, transformKeySchema } from './dto/transform-page.dto.ts';
import type { CreateGeneratedOutcome, EditOutcome } from './entities/page-edit.entity.ts';
import type { PageProposal, ProposalOutcome } from './entities/page-proposal.entity.ts';
import type { PageTransformContext, TransformSnapshot } from './entities/page-transform.entity.ts';
import type {
  ExactPageInput,
  Page,
  PageList,
  PageVersion,
  PageVersionPage
} from './entities/page.entity.ts';
import * as featureErrors from './errors.ts';
import { PagesRepository } from './pages.repository.ts';
import type { PageStore } from './pages.repository.types.ts';
import type {
  WholeDocumentExcerpt,
  ProposalReceiptQuery,
  TransformRetry,
  TransformFailure,
  NotePageWork,
  PageResult
} from './pages.service.types.ts';
import { validatePageTransform } from './transforms/decoders/page-transform.decoder.ts';
import { PageTransformsRepository } from './transforms/page-transforms.repository.ts';

/** Optional coordination from NotesModule, resolved on demand to avoid a module cycle. */
export const PAGE_NOTE_WORK = Symbol('PAGE_NOTE_WORK');

/** Name of the workflow that generates authored pages. */
export const PAGE_TRANSFORM_WORKFLOW = 'pages.transform';

/** Whether a generation event has lost request ownership: cancelled, superseded or published. */
export function transformInactive(
  request: Pick<TransformSnapshot, 'cancelled' | 'eventId' | 'resultVersionId'>,
  eventId: string
): boolean {
  return request.cancelled || request.eventId !== eventId || request.resultVersionId !== null;
}

/** Authored pages: library reads, editing, proposals, merges, generation and retirement. */
@BackupParticipant()
@Injectable()
export class PagesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: PagesRepository,
    private readonly transforms: PageTransformsRepository,
    private readonly outbox: OutboxService,
    private readonly workflows: WorkflowsService,
    private readonly sources: SourcesService,
    private readonly retirement: WorkflowRetirementService,
    private readonly modules: ModuleRef
  ) {}

  /** The notes coordination, or `unsupported` when no notes module is present. */
  notes(): NotePageWork {
    const notes = this.optionalNotes();

    if (!notes) throw featureErrors.unsupported('Note service is unavailable');

    return notes;
  }

  async count(input: CountPagesInput): Promise<bigint> {
    return this.read((store) => store.count(input));
  }

  async merges(input: ListMergesInput): Promise<TransformSnapshot[]> {
    return this.database.read(async (tx) => {
      const pending: TransformSnapshot[] = [];
      let page: TransformSnapshot[];

      do {
        page = await this.transforms.merges(tx, {
          ...input,
          pending: true,
          offset: pending.length,
          limit: 1000
        });
        pending.push(...page);
      } while (page.length === 1000);

      return [
        ...pending,
        ...(await this.transforms.merges(tx, { ...input, pending: false, offset: 0, limit: 3 }))
      ];
    });
  }

  async merge(input: MergeRequest): Promise<TransformSnapshot> {
    return this.write(async (tx) => {
      const value = mergeRequestSchema.parse(input);
      const store = this.repository.on(tx);
      const contextRequestId = `merge/${value.key}`;
      const existing = await this.transforms.findTransform(tx, {
        requestId: `document/${contextRequestId}`
      });
      const result = await this.transforms.requestTransform(tx, {
        contextRequestId,
        title: value.title,
        operations: ['combine', 'deduplicate', 'structure'],
        noteId: null,
        instruction: value.instruction,
        merge: value
      });

      if (existing) return result.request;

      const context = await this.mergeContextIn(tx, { requestId: result.request.id });

      for (const item of context.inputs) {
        const page = await store.page(item.pageId!);

        if (
          page.headVersionId !== (item.input.kind === 'page' ? item.input.versionId : null) ||
          page.archivedAt !== null
        )
          throw featureErrors.invalidInput('Select current, active page versions');
      }

      await this.emitRequested(tx, result.request);

      return result.request;
    });
  }

  generateStudyNotes(input: StudyNotesRequest): Promise<TransformSnapshot> {
    return this.notes().generateStudyNotes(input);
  }

  requestTransform(input: TransformRequest): Promise<TransformSnapshot> {
    return this.notes().requestPageTransform(input);
  }

  transform(input: TransformKey): Promise<TransformSnapshot> {
    return this.database.read((tx) => this.transforms.transform(tx, input));
  }

  async cancelTransform(input: TransformKey): Promise<TransformSnapshot> {
    const request = await this.write((tx) =>
      this.transforms.changeTransform(tx, { ...input, cancel: true, errorKind: null })
    );

    if (request.resultVersionId === null)
      await this.workflows.cancelCorrelatedExecutions(request.id, PAGE_TRANSFORM_WORKFLOW);

    return request;
  }

  async retryTransform(input: RetryTransformInput): Promise<TransformSnapshot> {
    const request = await this.transform(input);

    if (request.merge || request.studyNotes) return this.retryMerge(input);

    return this.notes().retryPageTransform(input);
  }

  async updateMetadata(input: PageMetadataInput): Promise<Page> {
    return this.write((tx) => this.repository.on(tx).updateMetadata(input));
  }

  async proposal(input: ProposalKey): Promise<PageProposal> {
    return this.read((store) => store.proposal(input));
  }

  async applyProposal(input: ApplyProposalInput): Promise<ProposalOutcome> {
    const notes = this.optionalNotes();

    if (notes) return notes.applyPageProposal(input);

    return this.write(async (tx) => {
      await this.assertStandalone(tx, input, 'application');

      return this.proposalCommitted(tx, await this.repository.on(tx).applyProposal(input));
    });
  }

  async keepProposal(input: KeepProposalInput): Promise<ProposalOutcome> {
    const notes = this.optionalNotes();

    if (notes) return notes.keepPageProposal(input);

    return this.write(async (tx) => {
      await this.assertStandalone(tx, input, 'retention');

      return this.proposalCommitted(tx, await this.repository.on(tx).keepProposal(input));
    });
  }

  async create(input: CreatePageInput): Promise<Page> {
    return this.write((tx) => this.createInTransaction(tx, input));
  }

  get(input: PageKey): Promise<Page> {
    return this.database.read((tx) => this.pageInTransaction(tx, input));
  }

  async list(input: ListPagesInput): Promise<PageList> {
    return this.read((store) => store.pages(input));
  }

  async version(input: VersionKey): Promise<PageVersion> {
    return this.read((store) => store.version(input.id));
  }

  async versions(input: ListVersionsInput): Promise<PageVersionPage> {
    return this.read((store) => store.versions(input));
  }

  async save(input: SavePageInput): Promise<EditOutcome> {
    return this.write(async (tx) => this.edited(tx, await this.repository.on(tx).save(input)));
  }

  async restore(input: RestorePageInput): Promise<EditOutcome> {
    return this.write(async (tx) => this.edited(tx, await this.repository.on(tx).restore(input)));
  }

  async copySource(input: SourceCopyInput): Promise<Page> {
    return this.write(async (tx) => {
      await this.sources.extractionInTransaction(tx, input);

      return this.created(tx, await this.repository.on(tx).copySource(input));
    });
  }

  async archive(input: ArchivePageInput): Promise<Page> {
    return this.write((tx) => this.repository.on(tx).archive(input));
  }

  async attach(input: PageLink): Promise<void> {
    await this.write((tx) => this.attachInTransaction(tx, input));
  }

  async saveInNote(noteId: NoteId, input: SavePageInput): Promise<EditOutcome> {
    return this.write(async (tx) => {
      const store = this.repository.on(tx);

      await store.assertInNote({ noteId, id: input.pageId });
      await store.page(input.pageId);

      return this.edited(tx, await store.save(input));
    });
  }

  async attachProject(input: PageProjectLink): Promise<void> {
    await this.write((tx) => this.repository.on(tx).attachProject(input));
  }

  async detachProject(input: PageProjectLink): Promise<void> {
    await this.write((tx) => this.repository.on(tx).detachProject(input));
  }

  async detach(input: PageLink): Promise<void> {
    await this.write((tx) => this.repository.on(tx).detach(input));
  }

  mergeContext(input: TransformKey): Promise<PageTransformContext> {
    return this.database.read((tx) => this.mergeContextIn(tx, input));
  }

  /** With `owner`, publishes only while that workflow step still owns its run. */
  async publishMerge(input: TransformPublication, owner?: AgentRunOwner): Promise<PageVersionId> {
    return this.write(async (tx) => {
      if (owner) await this.retirement.assertActive(tx, owner);

      const request = await this.transforms.transform(tx, input);

      if (!request.merge) throw featureErrors.invalidInput('Not a page merge');

      return this.publishTransformInTransaction(
        tx,
        request.resultVersionId === null ? await this.mergeContextIn(tx, input) : undefined,
        input
      );
    });
  }

  async retryMerge(input: TransformRetry): Promise<TransformSnapshot> {
    return this.write(async (tx) => {
      const request = await this.transforms.transform(tx, input);

      if (!request.merge && !request.studyNotes)
        throw featureErrors.invalidInput('Not a standalone generation');

      return this.retryTransformInTransaction(tx, input);
    });
  }

  async failTransform(input: TransformFailure): Promise<void> {
    await this.write(async (tx) => {
      if (transformInactive(await this.transforms.transform(tx, input), input.eventId)) return;

      await this.transforms.changeTransform(tx, { ...input, cancel: false });
      await this.outbox.emit(tx, {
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

  async createGenerated(input: CreateGeneratedPageInput): Promise<CreateGeneratedOutcome> {
    return this.write((tx) => this.repository.on(tx).createGenerated(input));
  }

  prepareNoteRetirement(
    tx: Transaction,
    input: { noteId: NoteId; contextIds: readonly string[] }
  ): Promise<string[]> {
    return this.transforms.retireNoteRequests(tx, input);
  }

  validateBackup(tx: Transaction): Promise<boolean> {
    return this.repository.on(tx).validateBackup();
  }

  async findProposalReceiptInTransaction(
    tx: Transaction,
    input: ProposalReceiptQuery
  ): Promise<ProposalOutcome | null> {
    return (await this.repository.on(tx).findProposalReceipt(input)) ?? null;
  }

  async applyProposalInTransaction(
    tx: Transaction,
    input: ApplyProposalInput,
    relevantValid: boolean
  ): Promise<ProposalOutcome> {
    return this.proposalCommitted(
      tx,
      await this.repository.on(tx).applyProposal({ ...input, relevantValid })
    );
  }

  async keepProposalInTransaction(
    tx: Transaction,
    input: KeepProposalInput
  ): Promise<ProposalOutcome> {
    return this.proposalCommitted(tx, await this.repository.on(tx).keepProposal(input));
  }

  findTransformInTransaction(
    tx: Transaction,
    input: TransformKey
  ): Promise<TransformSnapshot | null> {
    return this.transforms.findTransform(tx, input);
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

  async requestStudyNotesInTransaction(
    tx: Transaction,
    input: StudyNotesRequest
  ): Promise<{ created: boolean; request: TransformSnapshot }> {
    const result = await this.transforms.requestTransform(tx, {
      contextRequestId: `study-notes/${input.key}`,
      noteId: null,
      title: input.title,
      instruction: input.instruction,
      operations: ['summarize', 'structure'],
      studyNotes: input
    });

    if (result.created) await this.emitRequested(tx, result.request);

    return result;
  }

  async requestTransformInTransaction(
    tx: Transaction,
    context: PageTransformContext,
    input: TransformRequest
  ): Promise<TransformSnapshot> {
    if (context.requestId !== input.contextRequestId)
      throw featureErrors.invalidInput('Captured context mismatch');

    if (
      input.editTargetVersionId !== undefined &&
      !context.inputs.some(
        (item) =>
          item.input.kind === 'page' &&
          item.input.versionId === input.editTargetVersionId &&
          item.scope.kind === 'document'
      )
    )
      throw featureErrors.invalidInput('Proposals require a captured whole authored version');

    const result = await this.transforms.requestTransform(tx, {
      ...input,
      noteId: context.noteId,
      instruction: context.instruction
    });

    if (result.created) await this.emitRequested(tx, result.request);

    return result.request;
  }

  async publishTransformInTransaction(
    tx: Transaction,
    context: PageTransformContext | undefined,
    input: TransformPublication
  ): Promise<PageVersionId> {
    const store = this.repository.on(tx);
    const request = await this.transforms.transform(tx, input);

    if (request.cancelled || request.eventId !== input.generationEventId)
      throw featureErrors.cancelled('Page generation request is inactive');

    if (request.resultVersionId !== null) {
      await this.transforms.finishTransform(tx, { ...input, versionId: request.resultVersionId });

      return request.resultVersionId;
    }

    if (
      !context ||
      context.requestId !== request.contextRequestId ||
      context.instruction !== request.instruction
    )
      throw featureErrors.capturedPageInputsUnavailable();

    await this.validateMergeInputs(store, request);
    validatePageTransform(context, input, request.editTargetVersionId);

    const versionId = await this.writeTransformVersion(store, request, context, input);

    if (request.merge)
      for (const id of request.merge.versions)
        await store.archive({ id: (await store.version(id)).pageId, archived: true });

    await this.transforms.finishTransform(tx, { ...input, versionId });
    await this.outbox.emit(tx, {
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

  private async writeTransformVersion(
    store: PageStore,
    request: TransformSnapshot,
    context: PageTransformContext,
    input: TransformPublication
  ): Promise<PageVersionId> {
    const common = publicationContent(request, context, input);

    if (request.editTargetVersionId !== undefined) {
      const base = await store.version(request.editTargetVersionId);

      return (
        await store.proposeGenerated({
          ...common,
          pageId: base.pageId,
          expectedVersionId: base.id,
          key: `transform:${intentHash(transformKeySchema, input)}`
        })
      ).proposedVersionId;
    }

    return (
      await store.createGenerated({
        ...common,
        title: request.title,
        noteId: context.noteId ?? undefined,
        projectId: request.studyNotes?.projectId ?? request.merge?.projectId
      })
    ).version.id;
  }

  async retryTransformInTransaction(
    tx: Transaction,
    input: TransformRetry
  ): Promise<TransformSnapshot> {
    const existing = await this.transforms.transform(tx, input);

    if (existing.cancelled) throw featureErrors.cancelled('Page generation is cancelled');

    if (existing.resultVersionId !== null || existing.eventId === input.retryId) return existing;

    const request = await this.transforms.changeTransform(tx, {
      ...input,
      eventId: input.retryId,
      cancel: false,
      errorKind: null
    });

    await this.emitRequested(tx, request);

    return request;
  }

  transformInTransaction(tx: Transaction, input: TransformKey): Promise<TransformSnapshot> {
    return this.transforms.transform(tx, input);
  }

  async createInTransaction(tx: Transaction, input: CreatePageInput): Promise<Page> {
    return this.created(tx, await this.repository.on(tx).createResult(input));
  }

  async pageInTransaction(tx: Transaction, input: PageKey): Promise<Page> {
    const store = this.repository.on(tx);

    await store.assertInNote(input);

    return store.page(input.id);
  }

  versionInTransaction(tx: Transaction, id: PageVersionId): Promise<PageVersion> {
    return this.repository.on(tx).version(id);
  }

  async archiveNoteInTransaction(
    tx: Transaction,
    input: PageLink & { archivedAt: bigint | null }
  ): Promise<void> {
    await this.repository.on(tx).archiveNote(input);
  }

  async attachInTransaction(tx: Transaction, input: PageLink): Promise<void> {
    await this.repository.on(tx).attach(input);
  }

  private optionalNotes(): NotePageWork | undefined {
    return optionalProvider<NotePageWork>(this.modules, PAGE_NOTE_WORK);
  }

  private read<T>(work: (store: PageStore) => T | Promise<T>): Promise<T> {
    return this.database.read((tx) => work(this.repository.on(tx)));
  }

  private write<T>(work: (tx: Transaction) => T | Promise<T>): Promise<T> {
    return this.database.transaction(['pages'] as const, work);
  }

  private async mergeContextIn(
    tx: Transaction,
    input: TransformKey
  ): Promise<PageTransformContext> {
    const store = this.repository.on(tx);
    const request = await this.transforms.transform(tx, input);

    if (!request.merge) throw featureErrors.invalidInput('Not a page merge');

    const inputs = await Array.fromAsync(request.merge.versions, async (id) => {
      const version = await store.version(id);
      const page = await store.page(version.pageId);

      if (version.status !== 'published')
        throw featureErrors.invalidInput('Merge requires published pages');

      const excerpts = this.wholeDocumentExcerpts(version.document);

      if (!excerpts.length) throw featureErrors.invalidInput('Merge input has no text');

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
      throw featureErrors.invalidInput('Select distinct pages');

    const size = inputs.reduce(
      (total, item) =>
        total +
        JSON.stringify(item.document, (_, value: unknown) =>
          typeof value === 'bigint' ? String(value) : value
        ).length,
      0
    );

    if (size > 200000) throw featureErrors.invalidInput('Selected pages exceed merge limits');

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

  private async validateMergeInputs(store: PageStore, request: TransformSnapshot) {
    if (!request.merge) return;

    for (const id of request.merge.versions) {
      const page = await store.page((await store.version(id)).pageId);

      if (page.headVersionId !== id || page.archivedAt !== null)
        throw featureErrors.invalidInput('A selected page changed during the merge');
    }
  }

  /** Note-owned proposals go through notes, which coordinate their captured context. */
  private async assertStandalone(
    tx: Transaction,
    input: ProposalKey,
    action: 'application' | 'retention'
  ) {
    if (await this.transforms.findTransform(tx, input))
      throw featureErrors.unsupported(
        `Note proposal ${action} requires captured context coordination`
      );
  }

  private async emitRequested(tx: Transaction, request: TransformSnapshot) {
    await this.outbox.emit(tx, {
      type: 'PageGenerationRequested',
      eventId: request.eventId,
      causationId: null,
      correlationId: request.id,
      inputVersion: 1,
      depth: 0,
      requestId: request.id
    });
  }

  private async pagePublished(tx: Transaction, versionId: PageVersionId) {
    const eventId = crypto.randomUUID();

    await this.outbox.emit(tx, {
      type: 'PagePublished',
      eventId,
      causationId: null,
      correlationId: eventId,
      inputVersion: 1,
      depth: 0,
      versionId
    });
  }

  private async created(tx: Transaction, result: PageResult): Promise<Page> {
    if (!result.replayed && result.page.version)
      await this.pagePublished(tx, result.page.version.id);

    return result.page;
  }

  private async edited(tx: Transaction, result: EditOutcome): Promise<EditOutcome> {
    if (!result.replayed && result.outcome === 'saved')
      await this.pagePublished(tx, result.submittedVersionId);

    return result;
  }

  private async proposalCommitted(
    tx: Transaction,
    result: ProposalOutcome
  ): Promise<ProposalOutcome> {
    if (!result.replayed && result.resultVersionId !== null)
      await this.pagePublished(tx, result.resultVersionId);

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
