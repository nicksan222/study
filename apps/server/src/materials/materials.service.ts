/** @file Owns generated study material: library, export, generation, written exams. */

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
  MaterialCitation,
  MaterialCitationPage,
  MaterialCitationsInput,
  MaterialCountInput,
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
  ResolvedContentInput,
  RetryMaterialGenerationInput,
  SetMaterialCitationsInput,
  WrittenExamInput,
  WrittenExamResult
} from '@study/contracts';

import { AgentRunner } from '../core/ai/agent-runner.service.ts';
import { ContextPreparationService } from '../core/ai/context-preparation/context-preparation.service.ts';
import { BackupParticipant } from '../core/backups/backup-participant.decorator.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import type { AgentRunOwner } from '../core/workflows/agent-progress.service.ts';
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
import { MaterialBackupRepository } from './material-backup.repository.ts';
import { MaterialCitationsRepository } from './material-citations.repository.ts';
import { MaterialExportRepository } from './material-export.repository.ts';
import { MaterialGenerationHistoryRepository } from './material-generation-history.repository.ts';
import { MaterialGenerationPublicationRepository } from './material-generation-publication.repository.ts';
import { MaterialGenerationRequestsRepository } from './material-generation-requests.repository.ts';
import { MaterialGenerationRepository } from './material-generation.repository.ts';
import { MaterialListRepository } from './material-list.repository.ts';
import { MaterialReadsRepository } from './material-reads.repository.ts';
import { materialIntegrity } from './material-transactions.repository.ts';
import { MaterialVersionsRepository } from './material-versions.repository.ts';
import { MaterialWritesRepository } from './material-writes.repository.ts';
import { MaterialsRepository } from './materials.repository.ts';

const changes = ['materials'] as const;

/** The workflow that generates requested material; cancelling a request cancels its runs. */
export const materialGenerationWorkflowName = 'materials.generation';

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

function examEvidence(pages: ResolvedContentInput[]): ExamEvidence {
  return pages.map(({ name, document }) => ({
    name,
    preview: (document.blocks.find(({ text }) => text.trim())?.text ?? '').slice(0, 600)
  }));
}

function nextExamStep(step: ExamStep): ExamStep {
  return step.kind === 'answer' && step.history.length === writtenExamTurnLimit
    ? { ...step, kind: 'finish' }
    : step;
}

function requireExamTurn(
  result: WrittenExamResult,
  allowed: WrittenExamResult['kind'][]
): WrittenExamResult {
  if (!allowed.includes(result.kind)) throw new UnexpectedExamTurn();

  return result;
}

/** The turn kinds each step accepts; anything else is an unusable model answer. */
function examResult(step: ExamStep, next: WrittenExamResult): WrittenExamResult {
  if (step.kind === 'start') return requireExamTurn(next, ['opening', 'unavailable']);

  if (step.kind === 'hint') return requireExamTurn(next, ['hint']);

  if (next.kind === 'summary') {
    if (next.understood ? step.history.length >= 2 : step.kind === 'finish') return next;

    throw new UnexpectedExamTurn();
  }

  if (step.kind !== 'answer' || next.kind !== 'question') throw new UnexpectedExamTurn();

  const question = comparableQuestion(next.question);

  if (step.history.some((turn) => comparableQuestion(turn.question) === question))
    throw new UnexpectedExamTurn();

  return next;
}

@BackupParticipant()
@Injectable()
export class MaterialsService implements NoteMaterialLinks {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: MaterialsRepository,
    private readonly writes: MaterialWritesRepository,
    private readonly materialCitations: MaterialCitationsRepository,
    private readonly materialVersions: MaterialVersionsRepository,
    private readonly materialList: MaterialListRepository,
    private readonly materialReads: MaterialReadsRepository,
    private readonly backups: MaterialBackupRepository,
    private readonly exports: MaterialExportRepository,
    private readonly generation: MaterialGenerationRepository,
    private readonly generationRequests: MaterialGenerationRequestsRepository,
    private readonly generationPublication: MaterialGenerationPublicationRepository,
    private readonly generationHistory: MaterialGenerationHistoryRepository,
    private readonly outbox: OutboxService,
    private readonly retirement: WorkflowRetirementService,
    private readonly control: WorkflowControlService,
    private readonly sources: SourcesService,
    private readonly pages: PagesService,
    private readonly notes: NotesService,
    private readonly agents: AgentRunner,
    private readonly contextPreparation: ContextPreparationService
  ) {}

  // Library

  get(input: { id: MaterialId }): MaterialDetailDto {
    return this.database.read((tx) => this.materialReads.readMaterial(tx, input.id)!);
  }

  list(input: MaterialsInput): MaterialPage {
    return this.database.read((tx) => this.materialList.list(tx, input));
  }

  count(input: MaterialCountInput): bigint {
    return this.database.read((tx) => this.materialList.count(tx, input));
  }

  version(input: { id: MaterialVersionId }): MaterialVersionDetailDto {
    return this.database.read((tx) => this.materialVersions.materialVersion(tx, input));
  }

  versions(input: MaterialVersionsInput): MaterialVersionPage {
    return this.database.read((tx) => this.materialVersions.materialVersions(tx, input));
  }

  citations(input: MaterialCitationsInput): MaterialCitationPage {
    return this.database.read((tx) => this.materialCitations.citations(tx, input));
  }

  create(input: CreateMaterialInput): MaterialDetailDto {
    return this.database.transaction(changes, (tx) => {
      this.validateContentInputsInTransaction(tx, input.inputs ?? [], input.projectId);

      if ('sourceId' in input.content)
        throw new StudyError(
          'invalid_input',
          'Source acquisition already registers its library material'
        );

      const result = this.writes.createMaterial(tx, input);

      this.published(tx, result.version);

      return result;
    });
  }

  createVersion(input: CreateMaterialVersionInput): MaterialVersionDetailDto {
    return this.database.transaction(changes, (tx) => {
      this.validateContentInputsInTransaction(tx, input.inputs ?? []);
      const result = this.writes.createVersion(tx, input);

      this.published(tx, result);

      return result;
    });
  }

  archive(input: { id: MaterialId }): MaterialDetailDto {
    return this.database.transaction(changes, (tx) => this.writes.setArchived(tx, input.id, true));
  }

  unarchive(input: { id: MaterialId }): MaterialDetailDto {
    return this.database.transaction(changes, (tx) => this.writes.setArchived(tx, input.id, false));
  }

  publishVersion(input: { id: MaterialVersionId }): MaterialVersionDetailDto {
    return this.database.transaction(changes, (tx) => {
      this.validateContentInputsInTransaction(
        tx,
        this.materialVersions.materialVersion(tx, input).inputs
      );
      const result = this.writes.publishVersion(tx, input);

      this.published(tx, result);

      return result;
    });
  }

  setCitations(input: SetMaterialCitationsInput): MaterialCitation[] {
    return this.database.transaction(changes, (tx) => {
      for (const citation of input.citations) this.assertCitation(tx, citation);

      return this.materialCitations.setCitations(tx, input);
    });
  }

  attach(input: AttachMaterialInput): AttachMaterialInput {
    return this.database.transaction(changes, (tx) => this.attachInTransaction(tx, input));
  }

  attachInTransaction(tx: Transaction, input: AttachMaterialInput): AttachMaterialInput {
    return this.writes.attach(tx, input);
  }

  exportMaterialVersion(input: ExportMaterialVersionInput): MaterialVersionFile {
    return this.database.read((tx) => {
      const version = this.materialVersions.materialVersion(tx, { id: input.id });

      exportBudget().consume(version);
      const budget = exportBudget();

      budget.consume({ version, citations: [] });
      const { citations } = this.exports.exportCitationSnapshot(tx, {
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
    for (const version of this.backups.backupValidation(tx)) {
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
      this.generation
        .activeGenerations(tx, input)
        .filter((request) => !this.generationCancelled(tx, request.id))
    );
  }

  materialGeneration(input: {
    requestId: string;
    eventId?: string;
    verifyOnly?: boolean;
  }): MaterialGenerationSnapshot {
    return this.database.read((tx) => {
      const request = this.generation.materialGeneration(tx, input);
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
      const result = this.generationRequests.requestGeneration(tx, { requestId, request: input });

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
      const initial = this.generationRequests.requestGenerationOnce(tx, input);
      const prepared =
        initial.created || input.generationEventId === input.requestId
          ? initial
          : this.generationRequests.prepareGenerationRetry(tx, {
              requestId: input.requestId,
              retryId: input.generationEventId
            });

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
      const cancelled = this.generation.cancelGeneration(tx, input);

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
      const { request, created } = this.generationRequests.prepareGenerationRetry(tx, input);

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
      const request = this.generation.materialGeneration(tx, input);

      this.validateContentInputsInTransaction(tx, request.inputs, request.projectId, true);

      return this.generationHistory.history(tx, request, input.snapshot);
    });
  }

  openGenerationScope(input: { scopeId: string; projectId: ProjectId }): void {
    this.database.transaction(changes, (tx) => {
      this.generation.setGenerationScope(tx, input, true);
    });
  }

  closeGenerationScopeInTransaction(
    tx: Transaction,
    input: { scopeId: string; projectId: ProjectId }
  ): void {
    this.generation.setGenerationScope(tx, input, false);
  }

  publishMaterialGeneration(
    publication: MaterialGenerationPublication,
    owner: AgentRunOwner
  ): MaterialVersionId {
    return this.database.transaction(changes, (tx) => {
      this.retirement.assertActive(tx, owner);

      const request = this.generation.materialGeneration(tx, {
        requestId: publication.requestId,
        verifyOnly: true
      });
      const inputSnapshots = this.assertGenerationResumable(tx, request);
      const result = materialIntegrity(() =>
        this.generationPublication.publishGeneration(tx, { ...publication, inputSnapshots })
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

  notifyMaterialGenerationFailed(
    input: { requestId: string; generationEventId: string; errorKind: ErrorKind },
    owner: AgentRunOwner
  ): void {
    this.database.transaction(changes, (tx) => {
      this.retirement.assertActive(tx, owner);

      const { request, event, failureId, created } =
        this.generationRequests.prepareGenerationFailure(tx, input);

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
    const evidence = examEvidence(pages);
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
    const request = nextExamStep(step);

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
}
