/** @file Owns generated study material: library, export, generation, written exams and retirement. */

import { Injectable } from '@nestjs/common';
import {
  contentInputKey,
  hasTextualContent,
  resolvedContentInputSchema,
  StudyError,
  validBlockTextRange,
  writtenExamTurnLimit
} from '@study/contracts';
import type {
  ActiveMaterialGenerationsInput,
  AttachMaterialInput,
  ContentInput,
  CreateMaterialInput,
  CreateMaterialVersionInput,
  ErrorKind,
  ExportMaterialVersionInput,
  HistoryPreview,
  HistoryPrune,
  HistoryScope,
  MaterialCitation,
  MaterialCitationPage,
  MaterialCitationsInput,
  MaterialCountInput,
  MaterialDeletion,
  MaterialDeletionPreview,
  MaterialDetailDto,
  MaterialGeneration,
  MaterialGenerationHistory,
  MaterialGenerationHistoryReferences,
  MaterialGenerationInput,
  MaterialGenerationPublication,
  MaterialGenerationSnapshot,
  MaterialId,
  MaterialPage,
  MaterialsInput,
  MaterialVersionDetailDto,
  MaterialVersionFile,
  MaterialVersionId,
  MaterialVersionPage,
  MaterialVersionsInput,
  ProjectId,
  RequestHistoryPrune,
  RequestMaterialDeletion,
  ResolvedContentInput,
  RetryMaterialGenerationInput,
  SetMaterialCitationsInput,
  WorkflowEventType,
  WrittenExamInput,
  WrittenExamResult
} from '@study/contracts';

import { AgentRunner } from '../core/ai/agent-runner.service.ts';
import { ContextPreparationService } from '../core/ai/context-preparation/context-preparation.service.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { impactToken } from '../core/database/impact-token.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import { WorkflowControlService } from '../core/workflows/workflow-control.service.ts';
import { WorkflowRetirementService } from '../core/workflows/workflow-retirement.service.ts';
import { NotesService } from '../notes/notes.service.ts';
import type { NoteMaterialLinks } from '../notes/notes.service.ts';
import { PagesService } from '../pages/pages.service.ts';
import { SourcesService } from '../sources/sources.service.ts';
import { WrittenExamAgent } from './agents/written-exam.agent.ts';
import type { WrittenExamAgentInput } from './agents/written-exam.agent.ts';
import { exportBudget } from './codecs/export-budget.codec.ts';
import { serializeMaterialVersion } from './codecs/material-export.codec.ts';
import { materialIntegrity } from './material-transactions.repository.ts';
import { MaterialsRepository } from './materials.repository.ts';

const changes = ['materials'] as const;

/** The workflow that generates requested material; cancelling a request cancels its runs. */
export const materialGenerationWorkflowName = 'materials.generation';

/** Events whose pending work a material deletion or history prune retires. */
const retiredEventTypes: readonly WorkflowEventType[] = [
  'PracticeSlotRequested',
  'QuizAnswerSubmitted',
  'MaterialPublished',
  'MaterialGenerationRequested',
  'MaterialGenerationFailed'
];

type Impact = { readonly token: string; readonly requestIds: readonly string[] };

/**
 * Learning state that depends on material versions. Learning registers itself at startup so a
 * deletion or history prune previews, retires and removes its private work in the same
 * transaction, without materials depending on learning.
 */
export interface MaterialLearningParticipant {
  inspectMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]): Impact;
  prepareMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]): readonly string[];
  scrubMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]): void;
  prepareMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]): readonly string[];
  scrubMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]): void;
}

const noLearning: MaterialLearningParticipant = {
  inspectMaterialHistory: () => ({ token: '', requestIds: [] }),
  prepareMaterialHistory: () => [],
  scrubMaterialHistory: () => undefined,
  prepareMaterialDeletion: () => [],
  scrubMaterialDeletion: () => undefined
};

type ExamStep = WrittenExamInput['step'];

type ExamEvidence = WrittenExamAgentInput['evidence'];

class UnexpectedExamTurn extends StudyError {
  constructor() {
    super('internal', 'Unexpected written exam response');
  }
}

const comparableQuestion = (question: string) =>
  question
    .trim()
    .replace(/[.!?…！？。]+$/u, '')
    .trimEnd()
    .toLowerCase();

function expectedExamContinuation(
  step: Extract<ExamStep, { kind: 'answer' | 'finish' }>,
  next: WrittenExamResult
): boolean {
  if (next.kind === 'summary')
    return next.understood ? step.history.length >= 2 : step.kind === 'finish';

  if (step.kind !== 'answer' || next.kind !== 'question') return false;

  const question = comparableQuestion(next.question);

  return !step.history.some((turn) => comparableQuestion(turn.question) === question);
}

function expectedExamTurn(step: ExamStep, next: WrittenExamResult): boolean {
  if (step.kind === 'start') return next.kind === 'opening' || next.kind === 'unavailable';

  if (step.kind === 'hint') return next.kind === 'hint';

  return expectedExamContinuation(step, next);
}

/** The turn kinds each step accepts; anything else is an unusable model answer. */
function examResult(step: ExamStep, next: WrittenExamResult): WrittenExamResult {
  if (!expectedExamTurn(step, next)) throw new UnexpectedExamTurn();

  return next;
}

function requestedExamStep(step: ExamStep): ExamStep {
  if (step.kind === 'answer' && step.history.length === writtenExamTurnLimit)
    return { ...step, kind: 'finish' };

  return step;
}

@Injectable()
export class MaterialsService implements NoteMaterialLinks {
  private learning: MaterialLearningParticipant = noLearning;

  constructor(
    private readonly database: DatabaseService,
    private readonly repository: MaterialsRepository,
    private readonly outbox: OutboxService,
    private readonly retirement: WorkflowRetirementService,
    private readonly control: WorkflowControlService,
    private readonly sources: SourcesService,
    private readonly pages: PagesService,
    private readonly notes: NotesService,
    private readonly agents: AgentRunner,
    private readonly contextPreparation: ContextPreparationService
  ) {}

  /** Lets learning take part in material deletion and history pruning. */
  registerLearningParticipant(participant: MaterialLearningParticipant): void {
    this.learning = participant;
  }

  // Library

  get(input: { id: MaterialId }): MaterialDetailDto {
    return this.database.read((tx) => this.repository.stores(tx).library.material(input));
  }

  list(input: MaterialsInput): MaterialPage {
    return this.database.read((tx) => this.repository.stores(tx).library.materials(input));
  }

  count(input: MaterialCountInput): bigint {
    return this.database.read((tx) => this.repository.stores(tx).library.count(input));
  }

  version(input: { id: MaterialVersionId }): MaterialVersionDetailDto {
    return this.database.read((tx) => this.repository.stores(tx).versions.materialVersion(input));
  }

  versions(input: MaterialVersionsInput): MaterialVersionPage {
    return this.database.read((tx) => this.repository.stores(tx).versions.materialVersions(input));
  }

  citations(input: MaterialCitationsInput): MaterialCitationPage {
    return this.database.read((tx) => this.repository.stores(tx).citations.citations(input));
  }

  create(input: CreateMaterialInput): MaterialDetailDto {
    return this.database.transaction(changes, (tx) => {
      this.validateContentInputsInTransaction(tx, input.inputs ?? [], input.projectId);
      const result = this.repository.stores(tx).library.create(input);

      this.published(tx, result.version);

      return result;
    });
  }

  createVersion(input: CreateMaterialVersionInput): MaterialVersionDetailDto {
    return this.database.transaction(changes, (tx) => {
      this.validateContentInputsInTransaction(tx, input.inputs ?? []);
      const result = this.repository.stores(tx).library.createVersion(input);

      this.published(tx, result);

      return result;
    });
  }

  archive(input: { id: MaterialId }): MaterialDetailDto {
    return this.database.transaction(changes, (tx) =>
      this.repository.stores(tx).library.archive(input)
    );
  }

  unarchive(input: { id: MaterialId }): MaterialDetailDto {
    return this.database.transaction(changes, (tx) =>
      this.repository.stores(tx).library.unarchive(input)
    );
  }

  publishVersion(input: { id: MaterialVersionId }): MaterialVersionDetailDto {
    return this.database.transaction(changes, (tx) => {
      const stores = this.repository.stores(tx);

      this.validateContentInputsInTransaction(tx, stores.versions.materialVersion(input).inputs);
      const result = stores.library.publishVersion(input);

      this.published(tx, result);

      return result;
    });
  }

  setCitations(input: SetMaterialCitationsInput): MaterialCitation[] {
    return this.database.transaction(changes, (tx) => {
      for (const citation of input.citations) this.assertCitation(tx, citation);

      return this.repository.stores(tx).library.setCitations(input);
    });
  }

  attach(input: AttachMaterialInput): AttachMaterialInput {
    return this.database.transaction(changes, (tx) => this.attachInTransaction(tx, input));
  }

  attachInTransaction(tx: Transaction, input: AttachMaterialInput): AttachMaterialInput {
    return this.repository.stores(tx).library.attach(input);
  }

  exportMaterialVersion(input: ExportMaterialVersionInput): MaterialVersionFile {
    return this.database.read((tx) => {
      const stores = this.repository.stores(tx);
      const version = stores.versions.materialVersion({ id: input.id });

      exportBudget().consume(version);
      const budget = exportBudget();

      budget.consume({ version, citations: [] });
      const { citations } = stores.exportCitations.exportCitationSnapshot({
        id: input.id,
        budget: budget.remaining()
      });

      return serializeMaterialVersion(version, input.format, citations);
    });
  }

  // Exact content inputs

  contentInput(input: ContentInput): ResolvedContentInput {
    return this.database.read((tx) => this.readContentInput(tx, input));
  }

  /** Resolves each input through its owner; `textual` also requires captured text. */
  validateContentInputsInTransaction(
    tx: Transaction,
    inputs: readonly ContentInput[],
    projectId?: ProjectId,
    textual = false
  ): ResolvedContentInput[] {
    return inputs.map((input) => {
      const exact = this.readContentInput(tx, input, projectId);

      if (textual && !exact.document.blocks.some((block) => hasTextualContent(block.content)))
        throw new StudyError('invalid_input', 'Learning requires captured textual evidence');

      return exact;
    });
  }

  /** Every retained version still resolves its exact inputs and citations. */
  validateBackup(tx: Transaction): void {
    for (const version of this.repository.stores(tx).backup.backupValidation()) {
      for (const input of version.inputs) this.readContentInput(tx, input, undefined, true);

      for (const citation of version.citations) this.assertCitation(tx, citation, true);
    }
  }

  private readContentInput(
    tx: Transaction,
    input: ContentInput,
    projectId?: ProjectId,
    allowArchived = false
  ): ResolvedContentInput {
    if (input.kind === 'source') {
      if (
        projectId !== undefined &&
        !this.sources.belongsToProjectInTransaction(tx, input.sourceId, projectId)
      )
        throw new StudyError('invalid_input', 'Source is outside the requested project');

      return resolvedContentInputSchema.parse({
        input,
        ...this.sources.extractionInTransaction(tx, input)
      });
    }

    if (input.kind === 'note')
      return resolvedContentInputSchema.parse(
        this.notes.studyEvidenceInTransaction(tx, input, projectId)
      );

    const version = this.pages.versionInTransaction(tx, input.versionId);
    const page = this.pages.pageInTransaction(tx, { id: version.pageId });

    if (version.status !== 'published' || (!allowArchived && page.archivedAt !== null))
      throw new StudyError('invalid_input', 'Learning requires a published authored version');

    if (projectId !== undefined && !page.projectIds.includes(projectId))
      throw new StudyError('invalid_input', 'Page is outside the requested project');

    return resolvedContentInputSchema.parse({ input, ...version, name: page.title });
  }

  /** A citation must quote an anchored passage of its retained exact input. */
  private assertCitation(tx: Transaction, citation: MaterialCitation, allowArchived = false) {
    const { document } = this.readContentInput(tx, citation.input, undefined, allowArchived);
    const block = document.blocks.find(
      (candidate) =>
        Bun.deepEquals(candidate.anchor, citation.anchor, true) &&
        (citation.target === undefined || candidate.id === citation.target.blockId) &&
        candidate.text.includes(citation.quote)
    );

    if (!block)
      throw new StudyError('invalid_input', 'Citation does not match its exact source block');

    const range = citation.target;

    if (
      range &&
      (range.blockId !== block.id ||
        !validBlockTextRange(document, range) ||
        !block.text.slice(range.start, range.end).includes(citation.quote))
    )
      throw new StudyError('invalid_input', 'Citation does not match its exact source passage');
  }

  private published(tx: Transaction, version: MaterialVersionDetailDto) {
    if (version.status !== 'published') return;

    const eventId = crypto.randomUUID();

    this.outbox.emit(tx, {
      type: 'MaterialPublished',
      eventId,
      causationId: null,
      correlationId: eventId,
      inputVersion: 1,
      depth: 0,
      materialId: version.material_id,
      materialVersionId: version.id
    });
  }

  // Generation

  activeMaterialGenerations(input: ActiveMaterialGenerationsInput): MaterialGenerationSnapshot[] {
    return this.database.read((tx) =>
      this.repository
        .stores(tx)
        .activeGenerations.activeGenerations(input)
        .filter((request) => !this.generationCancelled(tx, request.id))
    );
  }

  materialGeneration(input: {
    requestId: string;
    eventId?: string;
    verifyOnly?: boolean;
  }): MaterialGenerationSnapshot {
    return this.database.read((tx) => {
      const request = this.repository.stores(tx).generation.materialGeneration(input);
      const cancelled =
        request.resultVersionId === null &&
        (request.cancelled || this.generationCancelled(tx, request.id));

      if (!input.verifyOnly) this.assertGenerationResumable(tx, request);

      return { ...request, cancelled };
    });
  }

  requestMaterialGeneration(input: MaterialGenerationInput): MaterialGeneration {
    return this.database.transaction(changes, (tx) => {
      const requestId = crypto.randomUUID();

      this.validateContentInputsInTransaction(tx, input.inputs, input.projectId, true);
      const result = this.repository.stores(tx).generation.request({ requestId, request: input });

      this.emitGenerationRequested(tx, {
        eventId: requestId,
        requestId,
        projectId: result.projectId,
        kind: result.kind
      });

      return result;
    });
  }

  /** Records a request and its attempt once; a repeated call returns the same request. */
  requestMaterialGenerationAttemptOnce(input: {
    requestId: string;
    generationEventId: string;
    request: MaterialGenerationInput;
  }): MaterialGeneration {
    return this.database.transaction(changes, (tx) => {
      this.validateContentInputsInTransaction(
        tx,
        input.request.inputs,
        input.request.projectId,
        true
      );
      const store = this.repository.stores(tx).generation;
      const initial = store.requestOnce(input);
      const prepared =
        initial.created || input.generationEventId === input.requestId
          ? initial
          : store.prepareRetry({ requestId: input.requestId, retryId: input.generationEventId });

      if (prepared.created)
        this.emitGenerationRequested(tx, {
          eventId: input.generationEventId,
          requestId: input.requestId,
          projectId: prepared.request.projectId,
          kind: prepared.request.kind
        });

      return prepared.request;
    });
  }

  async cancelMaterialGeneration(input: {
    requestId: string;
  }): Promise<MaterialGenerationSnapshot> {
    const { request, runs } = this.database.transaction(changes, (tx) => {
      const cancelled = this.repository.stores(tx).generation.cancelGeneration(input);

      return {
        request: cancelled,
        runs:
          cancelled.resultVersionId === null
            ? this.repository
                .correlatedRuns(tx, cancelled.id)
                .filter(
                  (run) =>
                    run.workflow === materialGenerationWorkflowName &&
                    run.status !== 'completed' &&
                    run.status !== 'cancelled' &&
                    run.status !== 'failed'
                )
            : []
      };
    });

    await Promise.all(runs.map((run) => this.control.cancel(run.id, 'Generation cancelled')));

    return request;
  }

  retryMaterialGeneration(input: RetryMaterialGenerationInput): MaterialGenerationSnapshot {
    return this.database.transaction(changes, (tx) => {
      const { request, created } = this.repository.stores(tx).generation.prepareRetry(input);

      this.assertGenerationResumable(tx, request);

      if (created)
        this.emitGenerationRequested(tx, {
          eventId: input.retryId,
          requestId: request.id,
          projectId: request.projectId,
          kind: request.kind
        });

      return request;
    });
  }

  materialGenerationHistory(input: {
    requestId: string;
    snapshot?: MaterialGenerationHistoryReferences;
  }): MaterialGenerationHistory {
    return this.database.read((tx) => {
      this.assertGenerationActive(tx, input.requestId);
      const store = this.repository.stores(tx).generation;
      const request = store.materialGeneration(input);

      this.validateContentInputsInTransaction(tx, request.inputs, request.projectId, true);

      return store.generationHistory({ request, snapshot: input.snapshot });
    });
  }

  openGenerationScope(input: { scopeId: string; projectId: ProjectId }): void {
    this.database.transaction(changes, (tx) => {
      this.repository.stores(tx).generation.openScope(input);
    });
  }

  closeGenerationScopeInTransaction(
    tx: Transaction,
    input: { scopeId: string; projectId: ProjectId }
  ): void {
    this.repository.stores(tx).generation.closeScope(input);
  }

  publishMaterialGeneration(publication: MaterialGenerationPublication): MaterialVersionId {
    return this.database.transaction(changes, (tx) => {
      const store = this.repository.stores(tx).generation;
      const request = store.materialGeneration({
        requestId: publication.requestId,
        verifyOnly: true
      });
      const inputSnapshots = this.assertGenerationResumable(tx, request);
      const result = materialIntegrity(() =>
        store.publishGeneration({ ...publication, inputSnapshots })
      );

      if (result.event && result.materialId !== undefined)
        this.outbox.emit(tx, {
          type: 'MaterialPublished',
          eventId: crypto.randomUUID(),
          causationId: result.event.eventId,
          correlationId: result.event.correlationId,
          inputVersion: 1,
          depth: result.event.depth + 1,
          materialId: result.materialId,
          materialVersionId: result.versionId,
          generationRequestId: publication.requestId
        });

      return result.versionId;
    });
  }

  notifyMaterialGenerationFailed(input: {
    requestId: string;
    generationEventId: string;
    errorKind: ErrorKind;
  }): void {
    this.database.transaction(changes, (tx) => {
      const { request, event, failureId, created } = this.repository
        .stores(tx)
        .generation.prepareFailure(input);

      if (created)
        this.outbox.emit(tx, {
          type: 'MaterialGenerationFailed',
          eventId: failureId,
          causationId: event.eventId,
          correlationId: request.id,
          inputVersion: 1,
          depth: event.depth + 1,
          requestId: request.id,
          projectId: request.projectId,
          kind: request.kind,
          generationEventId: event.eventId,
          errorKind: input.errorKind
        });
    });
  }

  private generationCancelled(tx: Transaction, requestId: string): boolean {
    return this.repository
      .correlatedRuns(tx, requestId)
      .some(
        (run) =>
          run.workflow === materialGenerationWorkflowName &&
          (run.status === 'cancelled' || run.cancelRequested)
      );
  }

  private assertGenerationActive(tx: Transaction, requestId: string) {
    if (this.generationCancelled(tx, requestId))
      throw new StudyError('cancelled', 'Cancelled generation cannot resume');
  }

  /** An unpublished request may resume only while active and backed by textual exact inputs. */
  private assertGenerationResumable(
    tx: Transaction,
    request: {
      id: string;
      resultVersionId: unknown;
      inputs: readonly ContentInput[];
      projectId?: ProjectId | undefined;
    }
  ): ResolvedContentInput[] {
    if (request.resultVersionId !== null) return [];

    this.assertGenerationActive(tx, request.id);

    return this.validateContentInputsInTransaction(tx, request.inputs, request.projectId, true);
  }

  private emitGenerationRequested(
    tx: Transaction,
    value: {
      eventId: string;
      requestId: string;
      projectId: MaterialGeneration['projectId'];
      kind: MaterialGeneration['kind'];
    }
  ) {
    this.outbox.emit(tx, {
      type: 'MaterialGenerationRequested',
      eventId: value.eventId,
      causationId: null,
      correlationId: value.requestId,
      inputVersion: 1,
      depth: 0,
      requestId: value.requestId,
      projectId: value.projectId,
      kind: value.kind
    });
  }

  // Written exam

  /** Runs one exam turn over the selected exact inputs; the transcript is never stored. */
  async writtenExam(input: WrittenExamInput, signal?: AbortSignal): Promise<WrittenExamResult> {
    const { projectId, inputs, step } = input;

    if (step.kind === 'hint' && step.current.hint !== undefined)
      throw new StudyError('invalid_input', 'Written exam already gave a hint');

    const load = () =>
      this.database.read((tx) =>
        this.validateContentInputsInTransaction(tx, inputs, projectId, true)
      );
    const pages = load();
    const catalog = this.contextPreparation.evidenceCatalog(
      pages.map(({ input: reference, name, document }) => ({
        key: contentInputKey(reference),
        reference,
        name,
        blocks: document.blocks
      }))
    );
    const evidence: ExamEvidence = pages.map(({ name, document }) => ({
      name,
      preview: (document.blocks.find(({ text }) => text.trim())?.text ?? '').slice(0, 600)
    }));
    const searched = new Set<string>();
    const run = async (request: ExamStep, shown: ExamEvidence) => {
      const { next } = await this.agents.run(
        WrittenExamAgent,
        { step: request, evidence: shown },
        {
          signal,
          maxRetries: 0,
          recordInput: false,
          searchSources: (query) => {
            load();
            searched.add(query.trim().toLowerCase());

            return catalog.search(query);
          }
        }
      );

      load();

      return next;
    };
    const request = requestedExamStep(step);

    if (request.kind === 'finish') {
      const recap = async () => examResult(request, await run(request, evidence));

      return recap().catch((error: unknown) => {
        if (error instanceof UnexpectedExamTurn) return recap();

        throw error;
      });
    }

    const next = await run(request, evidence);

    if (next.kind === 'unavailable' && step.kind === 'start' && step.topic) {
      const matches = searched.has(step.topic.trim().toLowerCase())
        ? []
        : catalog.search(step.topic).map(({ name, text }) => ({ name, preview: text }));

      if (matches.length > 0)
        return examResult(request, await run(request, [...evidence, ...matches]));
    }

    return examResult(request, next);
  }

  // History pruning

  previewHistoryPrune(scope: HistoryScope): Promise<HistoryPreview> {
    return Promise.try(() => this.database.read((tx) => this.historyPreview(tx, scope)));
  }

  requestHistoryPrune(input: RequestHistoryPrune): Promise<HistoryPrune> {
    return Promise.try(() =>
      this.database.transaction(changes, (tx) => {
        const stores = this.repository.stores(tx);
        const store = stores.history;

        if (store.findMaterialHistory(input) !== undefined) return store.accept(input);

        const current = this.historyPreview(tx, input);

        if (
          current.token !== input.token ||
          impactToken(current.candidateIds) !== impactToken(input.candidateIds)
        )
          throw new StudyError('invalid_input', 'History preview changed');

        const state = store.accept(input);

        stores.cleanup.prepare({
          kind: 'history',
          id: state.operationId,
          versionIds: state.candidateIds
        });
        store.retain({
          operationId: state.operationId,
          requestIds: stores.historyPublication.materialHistoryPublication(state.candidateIds),
          kind: 'publication'
        });
        store.retain({
          operationId: state.operationId,
          requestIds: this.learning.inspectMaterialHistory(tx, state.candidateIds).requestIds,
          kind: 'learning'
        });
        this.learning.prepareMaterialHistory(tx, state.candidateIds);
        this.retirement.retire(tx, this.historyRequests(tx, state.operationId), retiredEventTypes);
        this.emitHistory(tx, state);

        return state;
      })
    );
  }

  historyPrune(input: { operationId: string }): HistoryPrune {
    return this.database.read((tx) => this.repository.stores(tx).history.materialHistory(input));
  }

  retryHistoryPrune(input: { operationId: string }): HistoryPrune {
    return this.database.transaction(changes, (tx) => {
      const store = this.repository.stores(tx).history;
      const prior = store.materialHistory(input);
      const state = store.retry({
        ...input,
        pendingTerminal: this.repository.attemptTerminal(tx, prior.operationId, prior.attempt)
      });

      if (state.attempt !== prior.attempt) this.emitHistory(tx, state);

      return state;
    });
  }

  /** Retires the work of a prune; the returned runs are terminated after commit. */
  materialHistoryExecutions(operationId: string): string[] {
    return this.database.transaction(changes, (tx) =>
      this.retirement.retire(tx, this.historyRequests(tx, operationId), retiredEventTypes)
    );
  }

  finishMaterialHistory(input: { operationId: string; attempt: number }): HistoryPrune {
    return this.database.transaction(changes, (tx) => {
      const stores = this.repository.stores(tx);
      const state = stores.history.materialHistory(input);

      if (state.status === 'completed' || state.attempt !== input.attempt) return state;

      stores.cleanup.scrub({ kind: 'history', id: input.operationId });
      this.learning.scrubMaterialHistory(tx, state.candidateIds);
      stores.history.scrub(input);
      this.retirement.scrub(tx, this.historyRequests(tx, input.operationId));

      return stores.history.settle({ ...input, errorKind: null });
    });
  }

  failMaterialHistory(input: {
    operationId: string;
    attempt: number;
    errorKind: ErrorKind;
  }): HistoryPrune {
    return this.database.transaction(changes, (tx) =>
      this.repository.stores(tx).history.settle(input)
    );
  }

  private historyPreview(tx: Transaction, scope: HistoryScope): HistoryPreview {
    const base = this.repository.stores(tx).historyPreview.materialHistoryPreview(scope);
    const learning = this.learning.inspectMaterialHistory(tx, base.candidateIds);

    return {
      ...base,
      privateRequestIds: [...new Set([...base.privateRequestIds, ...learning.requestIds])],
      token: impactToken([base.token, learning.token])
    };
  }

  private historyRequests(tx: Transaction, operationId: string): string[] {
    return [
      ...this.repository.stores(tx).historyOwnership.materialHistoryOwnership({ operationId })
    ];
  }

  private emitHistory(tx: Transaction, state: HistoryPrune) {
    this.outbox.emit(tx, {
      type: 'MaterialHistoryPruneRequested',
      eventId: `${state.operationId}/${state.attempt}`,
      causationId: null,
      correlationId: state.operationId,
      inputVersion: 1,
      depth: 0,
      operationId: state.operationId,
      attempt: state.attempt
    });
  }

  // Deletion

  previewDeletion(input: { materialId: MaterialId }): Promise<MaterialDeletionPreview> {
    return Promise.try(() =>
      this.database.read((tx) => this.deletionPreview(tx, input.materialId))
    );
  }

  requestDeletion(input: RequestMaterialDeletion): Promise<MaterialDeletion> {
    return Promise.try(() =>
      this.database.transaction(changes, (tx) => {
        const stores = this.repository.stores(tx);
        const prior = stores.deletion.findMaterialDeletion(input.materialId);

        if (prior === undefined && this.deletionPreview(tx, input.materialId).token !== input.token)
          throw new StudyError('invalid_input', 'Deletion preview changed');

        const base =
          prior === undefined
            ? stores.deletionPreview.materialDeletionPreview(input.materialId)
            : null;
        const status = stores.deletion.accept({
          ...input,
          token: base?.token ?? input.token,
          operationId: crypto.randomUUID()
        });

        if (prior !== undefined) return status;

        stores.cleanup.prepare({ kind: 'deletion', id: status.materialId });
        stores.deletionOwnership.retain({
          deletionId: status.materialId,
          requestIds: this.learning.prepareMaterialDeletion(tx, status.materialIds),
          kind: 'learning'
        });
        stores.deletionOwnership.retain({
          deletionId: status.materialId,
          requestIds: stores.deletionOwnership.materialDeletionOwnership(status.materialId)
            .publicationIds,
          kind: 'publication'
        });
        this.retirement.retire(tx, this.deletionRequests(tx, status.materialId), retiredEventTypes);
        this.emitDeletion(tx, status);

        return status;
      })
    );
  }

  deletion(input: { materialId: MaterialId }): MaterialDeletion {
    return this.database.read((tx) =>
      this.repository.stores(tx).deletion.materialDeletion(input.materialId)
    );
  }

  retryDeletion(input: { materialId: MaterialId }): MaterialDeletion {
    return this.database.transaction(changes, (tx) => {
      const store = this.repository.stores(tx).deletion;
      const prior = store.materialDeletion(input.materialId);
      const status = store.retry({
        materialId: input.materialId,
        pendingTerminal: this.repository.attemptTerminal(tx, prior.operationId, prior.attempt)
      });

      if (status.attempt !== prior.attempt) this.emitDeletion(tx, status);

      return status;
    });
  }

  /** Retires the work of a deletion; the returned runs are terminated after commit. */
  materialDeletionExecutions(materialId: MaterialId): string[] {
    return this.database.transaction(changes, (tx) =>
      this.retirement.retire(tx, this.deletionRequests(tx, materialId), retiredEventTypes)
    );
  }

  finishMaterialDeletion(input: { materialId: MaterialId; attempt: number }): MaterialDeletion {
    return this.database.transaction(changes, (tx) => {
      const stores = this.repository.stores(tx);
      const status = stores.deletion.materialDeletion(input.materialId);

      if (status.status === 'completed' || status.attempt !== input.attempt) return status;

      stores.cleanup.scrub({ kind: 'deletion', id: status.materialId });
      this.learning.scrubMaterialDeletion(tx, status.materialIds);
      stores.deletion.scrub(status.materialId);
      this.retirement.scrub(tx, this.deletionRequests(tx, status.materialId));

      return stores.deletion.settle({ ...input, errorKind: null });
    });
  }

  failMaterialDeletion(input: {
    materialId: MaterialId;
    attempt: number;
    errorKind: ErrorKind;
  }): MaterialDeletion {
    return this.database.transaction(changes, (tx) =>
      this.repository.stores(tx).deletion.settle(input)
    );
  }

  private deletionPreview(tx: Transaction, materialId: MaterialId): MaterialDeletionPreview {
    const base = this.repository.stores(tx).deletionPreview.materialDeletionPreview(materialId);
    const learning = this.learning.inspectMaterialHistory(tx, base.versionIds);

    return {
      ...base,
      token: impactToken([base.token, learning.token]),
      privateRequestIds: [...new Set([...base.privateRequestIds, ...learning.requestIds])]
    };
  }

  private deletionRequests(tx: Transaction, materialId: MaterialId): string[] {
    return [
      ...this.repository.stores(tx).deletionOwnership.materialDeletionOwnership(materialId)
        .requestIds
    ];
  }

  private emitDeletion(tx: Transaction, status: MaterialDeletion) {
    this.outbox.emit(tx, {
      type: 'MaterialDeletionRequested',
      eventId: `${status.operationId}/${status.attempt}`,
      causationId: null,
      correlationId: status.operationId,
      inputVersion: 1,
      depth: 0,
      materialId: status.materialId,
      attempt: status.attempt
    });
  }
}
