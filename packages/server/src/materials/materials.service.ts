import { Injectable } from '@nestjs/common';
import { hasTextualContent, validBlockTextRange } from '@study/server/api';
/** @file Owns generated study material: library, export, generation, written exams. */
import { isEqual } from 'es-toolkit';
import { z } from 'zod';

import { StudyError } from '#api/errors';
import type { ErrorKind } from '#api/errors';
import type { MaterialVersionId, ProjectId } from '#api/ids';
import { contentInputKey, resolvedContentInputSchema } from '#api/inputs';
import type { ContentInput, ResolvedContentInput } from '#api/inputs';
import { AgentRunner, ContextPreparationService } from '#core/ai';
import type { CapturedSources } from '#core/ai';
import { BackupParticipant } from '#core/backups';
import { DatabaseService, filterAsync } from '#core/database';
import type { Transaction } from '#core/database';
import { OutboxService } from '#core/outbox';
import { WorkflowControlService, WorkflowRetirementService } from '#core/workflows';
import type { AgentRunOwner } from '#core/workflows';
import { NotesService } from '#notes';
import type { NoteMaterialLinks } from '#notes';
import { PagesService } from '#pages';
import { SourcesService } from '#sources';

import { WrittenExamAgent } from './agents/written-exam.agent.ts';
import type {
  AttachMaterialInput,
  CreateMaterialInput,
  CreateMaterialVersionInput,
  SetMaterialCitationsInput
} from './dto/create-material.dto.ts';
import type { ExportMaterialVersionInput } from './dto/export-material-version.dto.ts';
import type {
  MaterialCitationsInput,
  MaterialCountInput,
  MaterialInput,
  MaterialsInput,
  MaterialVersionInput,
  MaterialVersionsInput
} from './dto/get-material.dto.ts';
import type {
  ActiveMaterialGenerationsInput,
  MaterialGenerationInput,
  MaterialGenerationKey,
  RetryMaterialGenerationInput
} from './dto/request-material-generation.dto.ts';
import type { WrittenExamInput } from './dto/take-written-exam.dto.ts';
import type { MaterialCitation } from './entities/material-citation.entity.ts';
import type {
  MaterialGeneration,
  MaterialGenerationPublication,
  MaterialGenerationSnapshot
} from './entities/material-generation.entity.ts';
import type {
  MaterialCitationPage,
  MaterialPage,
  MaterialVersionPage
} from './entities/material-page.entity.ts';
import type { MaterialVersionFile } from './entities/material-version-file.entity.ts';
import type { MaterialDetailDto, MaterialVersionDetailDto } from './entities/material.entity.ts';
import { writtenExamTurnLimit } from './entities/written-exam.entity.ts';
import type { WrittenExamResult } from './entities/written-exam.entity.ts';
import * as featureErrors from './errors.ts';
import type {
  MaterialGenerationHistory,
  MaterialGenerationHistoryReferences
} from './generation/dto/material-generation-model.dto.ts';
import { MaterialGenerationHistoryRepository } from './generation/material-generation-history.repository.ts';
import { MaterialGenerationPublicationRepository } from './generation/material-generation-publication.repository.ts';
import { MaterialGenerationRequestsRepository } from './generation/material-generation-requests.repository.ts';
import { MaterialGenerationRepository } from './generation/material-generation.repository.ts';
import { MaterialCitationsRepository } from './library/material-citations.repository.ts';
import { MaterialListRepository } from './library/material-list.repository.ts';
import { MaterialReadsRepository } from './library/material-reads.repository.ts';
import { materialIntegrity } from './library/material-transactions.repository.ts';
import { MaterialVersionsRepository } from './library/material-versions.repository.ts';
import { MaterialWritesRepository } from './library/material-writes.repository.ts';
import { MaterialsRepository } from './materials.repository.ts';
import type { ExamEvidence, ExamStep } from './materials.service.types.ts';
import { exportBudget } from './portability/codecs/export-budget.codec.ts';
import { serializeMaterialVersion } from './portability/codecs/material-export.codec.ts';
import { MaterialBackupRepository } from './portability/material-backup.repository.ts';
import { MaterialExportRepository } from './portability/material-export.repository.ts';

const changes = ['materials'] as const;

/** The workflow that generates requested material; cancelling a request cancels its runs. */
export const materialGenerationWorkflowName = 'materials.generation';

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

/** Evidence references are input keys so prepared plans stay plain JSON. */
const inputKeySchema = z.string().min(1);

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

  async get(input: MaterialInput): Promise<MaterialDetailDto> {
    return this.database.read(async (tx) => (await this.materialReads.readMaterial(tx, input.id))!);
  }

  async list(input: MaterialsInput): Promise<MaterialPage> {
    return this.database.read(async (tx) => this.materialList.list(tx, input));
  }

  async count(input: MaterialCountInput): Promise<bigint> {
    return this.database.read(async (tx) => this.materialList.count(tx, input));
  }

  async version(input: MaterialVersionInput): Promise<MaterialVersionDetailDto> {
    return this.database.read(async (tx) => this.materialVersions.materialVersion(tx, input));
  }

  async versions(input: MaterialVersionsInput): Promise<MaterialVersionPage> {
    return this.database.read(async (tx) => this.materialVersions.materialVersions(tx, input));
  }

  async citations(input: MaterialCitationsInput): Promise<MaterialCitationPage> {
    return this.database.read(async (tx) => this.materialCitations.citations(tx, input));
  }

  async create(input: CreateMaterialInput): Promise<MaterialDetailDto> {
    return this.database.transaction(changes, async (tx) => {
      await this.validateContentInputsInTransaction(tx, input.inputs ?? [], input.projectId);

      const result = await this.writes.createMaterial(tx, input);

      await this.published(tx, result.version);

      return result;
    });
  }

  async createVersion(input: CreateMaterialVersionInput): Promise<MaterialVersionDetailDto> {
    return this.database.transaction(changes, async (tx) => {
      await this.validateContentInputsInTransaction(tx, input.inputs ?? []);
      const result = await this.writes.createVersion(tx, input);

      await this.published(tx, result);

      return result;
    });
  }

  async archive(input: MaterialInput): Promise<MaterialDetailDto> {
    return this.database.transaction(changes, async (tx) =>
      this.writes.setArchived(tx, input.id, true)
    );
  }

  async unarchive(input: MaterialInput): Promise<MaterialDetailDto> {
    return this.database.transaction(changes, async (tx) =>
      this.writes.setArchived(tx, input.id, false)
    );
  }

  async publishVersion(input: { id: MaterialVersionId }): Promise<MaterialVersionDetailDto> {
    return this.database.transaction(changes, async (tx) => {
      await this.validateContentInputsInTransaction(
        tx,
        (await this.materialVersions.materialVersion(tx, input)).inputs
      );
      const result = await this.writes.publishVersion(tx, input);

      await this.published(tx, result);

      return result;
    });
  }

  async setCitations(input: SetMaterialCitationsInput): Promise<MaterialCitation[]> {
    return this.database.transaction(changes, async (tx) => {
      for (const citation of input.citations) await this.assertCitation(tx, citation);

      return this.materialCitations.setCitations(tx, input);
    });
  }

  async attach(input: AttachMaterialInput): Promise<AttachMaterialInput> {
    return this.database.transaction(changes, async (tx) => this.attachInTransaction(tx, input));
  }

  async attachInTransaction(
    tx: Transaction,
    input: AttachMaterialInput
  ): Promise<AttachMaterialInput> {
    return this.writes.attach(tx, input);
  }

  async exportMaterialVersion(input: ExportMaterialVersionInput): Promise<MaterialVersionFile> {
    return this.database.read(async (tx) => {
      const version = await this.materialVersions.materialVersion(tx, { id: input.id });

      exportBudget().consume(version);
      const budget = exportBudget();

      budget.consume({ version, citations: [] });
      const { citations } = await this.exports.exportCitationSnapshot(tx, {
        id: input.id,
        budget: budget.remaining()
      });

      return serializeMaterialVersion(version, input.format, citations);
    });
  }

  // Exact content inputs

  async contentInput(input: ContentInput): Promise<ResolvedContentInput> {
    return this.database.read(async (tx) => this.readContentInput(tx, input));
  }

  /** The inputs as evidence for a writer, each loaded when it is first read. */
  contextSources(inputs: readonly ContentInput[]): CapturedSources<string> {
    return {
      referenceSchema: inputKeySchema,
      documents: inputs.map((input) => ({
        key: contentInputKey(input),
        reference: contentInputKey(input),
        load: async () => this.contentInput(input)
      }))
    };
  }

  /** Resolves each input through its owner; `textual` also requires captured text. */
  async validateContentInputsInTransaction(
    tx: Transaction,
    inputs: readonly ContentInput[],
    projectId?: ProjectId,
    textual = false
  ): Promise<ResolvedContentInput[]> {
    return await Array.fromAsync(inputs, async (input) => {
      const exact = await this.readContentInput(tx, input, projectId);

      if (textual && !exact.document.blocks.some((block) => hasTextualContent(block.content)))
        throw featureErrors.invalidInput('Learning requires captured textual evidence');

      return exact;
    });
  }

  /** Every retained version still resolves its exact inputs and citations. */
  async validateBackup(tx: Transaction): Promise<void> {
    for (const version of await this.backups.backupValidation(tx)) {
      for (const input of version.inputs) await this.readContentInput(tx, input, undefined, true);

      for (const citation of version.citations) await this.assertCitation(tx, citation, true);
    }
  }

  private async readContentInput(
    tx: Transaction,
    input: ContentInput,
    projectId?: ProjectId,
    allowArchived = false
  ): Promise<ResolvedContentInput> {
    if (input.kind === 'source') {
      if (
        projectId !== undefined &&
        !(await this.sources.belongsToProjectInTransaction(tx, input.sourceId, projectId))
      )
        throw featureErrors.invalidInput('Source is outside the requested project');

      return resolvedContentInputSchema.parse({
        input,
        ...(await this.sources.extractionInTransaction(tx, input))
      });
    }

    if (input.kind === 'note')
      return resolvedContentInputSchema.parse(
        await this.notes.studyEvidenceInTransaction(tx, input, projectId)
      );

    const version = await this.pages.versionInTransaction(tx, input.versionId);
    const page = await this.pages.pageInTransaction(tx, { id: version.pageId });

    if (version.status !== 'published' || (!allowArchived && page.archivedAt !== null))
      throw featureErrors.invalidInput('Learning requires a published authored version');

    if (projectId !== undefined && !page.projectIds.includes(projectId))
      throw featureErrors.invalidInput('Page is outside the requested project');

    return resolvedContentInputSchema.parse({ input, ...version, name: page.title });
  }

  /** A citation must quote an anchored passage of its retained exact input. */
  private async assertCitation(tx: Transaction, citation: MaterialCitation, allowArchived = false) {
    const { document } = await this.readContentInput(tx, citation.input, undefined, allowArchived);
    const block = document.blocks.find(
      (candidate) =>
        isEqual(candidate.anchor, citation.anchor) &&
        (citation.target === undefined || candidate.id === citation.target.blockId) &&
        candidate.text.includes(citation.quote)
    );

    if (!block) throw featureErrors.invalidInput('Citation does not match its exact source block');

    const range = citation.target;

    if (
      range &&
      (range.blockId !== block.id ||
        !validBlockTextRange(document, range) ||
        !block.text.slice(range.start, range.end).includes(citation.quote))
    )
      throw featureErrors.invalidInput('Citation does not match its exact source passage');
  }

  private async published(tx: Transaction, version: MaterialVersionDetailDto) {
    if (version.status !== 'published') return;

    const eventId = crypto.randomUUID();

    await this.outbox.emit(tx, {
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

  async activeMaterialGenerations(
    input: ActiveMaterialGenerationsInput
  ): Promise<MaterialGenerationSnapshot[]> {
    return this.database.read(
      async (tx) =>
        await filterAsync(
          await this.generation.activeGenerations(tx, input),
          async (request) => !(await this.generationCancelled(tx, request.id))
        )
    );
  }

  async materialGeneration(
    input: MaterialGenerationKey & { eventId?: string; verifyOnly?: boolean }
  ): Promise<MaterialGenerationSnapshot> {
    return this.database.read(async (tx) => {
      const request = await this.generation.materialGeneration(tx, input);
      const cancelled =
        request.resultVersionId === null &&
        (request.cancelled || (await this.generationCancelled(tx, request.id)));

      if (!input.verifyOnly) await this.assertGenerationResumable(tx, request);

      return { ...request, cancelled };
    });
  }

  async requestMaterialGeneration(input: MaterialGenerationInput): Promise<MaterialGeneration> {
    return this.database.transaction(changes, async (tx) => {
      const requestId = crypto.randomUUID();

      await this.validateContentInputsInTransaction(tx, input.inputs, input.projectId, true);
      const result = await this.generationRequests.requestGeneration(tx, {
        requestId,
        request: input
      });

      await this.emitGenerationRequested(tx, {
        eventId: requestId,
        requestId,
        projectId: result.projectId,
        kind: result.kind
      });

      return result;
    });
  }

  /** Records a request and its attempt once; a repeated call returns the same request. */
  async requestMaterialGenerationAttemptOnce(input: {
    requestId: string;
    generationEventId: string;
    request: MaterialGenerationInput;
  }): Promise<MaterialGeneration> {
    return this.database.transaction(changes, async (tx) => {
      await this.validateContentInputsInTransaction(
        tx,
        input.request.inputs,
        input.request.projectId,
        true
      );
      const initial = await this.generationRequests.requestGenerationOnce(tx, input);
      const prepared =
        initial.created || input.generationEventId === input.requestId
          ? initial
          : await this.generationRequests.prepareGenerationRetry(tx, {
              requestId: input.requestId,
              retryId: input.generationEventId
            });

      if (prepared.created)
        await this.emitGenerationRequested(tx, {
          eventId: input.generationEventId,
          requestId: input.requestId,
          projectId: prepared.request.projectId,
          kind: prepared.request.kind
        });

      return prepared.request;
    });
  }

  async cancelMaterialGeneration(
    input: MaterialGenerationKey
  ): Promise<MaterialGenerationSnapshot> {
    const { request, runs } = await this.database.transaction(changes, async (tx) => {
      const cancelled = await this.generation.cancelGeneration(tx, input);

      return {
        request: cancelled,
        runs:
          cancelled.resultVersionId === null
            ? (await this.repository.correlatedRuns(tx, cancelled.id)).filter(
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

  async retryMaterialGeneration(
    input: RetryMaterialGenerationInput
  ): Promise<MaterialGenerationSnapshot> {
    return this.database.transaction(changes, async (tx) => {
      const { request, created } = await this.generationRequests.prepareGenerationRetry(tx, input);

      await this.assertGenerationResumable(tx, request);

      if (created)
        await this.emitGenerationRequested(tx, {
          eventId: input.retryId,
          requestId: request.id,
          projectId: request.projectId,
          kind: request.kind
        });

      return request;
    });
  }

  async materialGenerationHistory(input: {
    requestId: string;
    snapshot?: MaterialGenerationHistoryReferences;
  }): Promise<MaterialGenerationHistory> {
    return this.database.read(async (tx) => {
      await this.assertGenerationActive(tx, input.requestId);
      const request = await this.generation.materialGeneration(tx, input);

      await this.validateContentInputsInTransaction(tx, request.inputs, request.projectId, true);

      return this.generationHistory.history(tx, request, input.snapshot);
    });
  }

  async openGenerationScope(input: { scopeId: string; projectId: ProjectId }): Promise<void> {
    await this.database.transaction(changes, async (tx) => {
      await this.generation.setGenerationScope(tx, input, true);
    });
  }

  async closeGenerationScopeInTransaction(
    tx: Transaction,
    input: { scopeId: string; projectId: ProjectId }
  ): Promise<void> {
    await this.generation.setGenerationScope(tx, input, false);
  }

  async publishMaterialGeneration(
    publication: MaterialGenerationPublication,
    owner: AgentRunOwner
  ): Promise<MaterialVersionId> {
    return this.database.transaction(changes, async (tx) => {
      await this.retirement.assertActive(tx, owner);

      const request = await this.generation.materialGeneration(tx, {
        requestId: publication.requestId,
        verifyOnly: true
      });
      const inputSnapshots = await this.assertGenerationResumable(tx, request);
      const result = await materialIntegrity(async () =>
        this.generationPublication.publishGeneration(tx, { ...publication, inputSnapshots })
      );

      if (result.event && result.materialId !== undefined)
        await this.outbox.emit(tx, {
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

  async notifyMaterialGenerationFailed(
    input: { requestId: string; generationEventId: string; errorKind: ErrorKind },
    owner: AgentRunOwner
  ): Promise<void> {
    await this.database.transaction(changes, async (tx) => {
      await this.retirement.assertActive(tx, owner);

      const { request, event, failureId, created } =
        await this.generationRequests.prepareGenerationFailure(tx, input);

      if (created)
        await this.outbox.emit(tx, {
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

  private async generationCancelled(tx: Transaction, requestId: string): Promise<boolean> {
    return (await this.repository.correlatedRuns(tx, requestId)).some(
      (run) =>
        run.workflow === materialGenerationWorkflowName &&
        (run.status === 'cancelled' || run.cancelRequested)
    );
  }

  private async assertGenerationActive(tx: Transaction, requestId: string) {
    if (await this.generationCancelled(tx, requestId))
      throw featureErrors.cancelled('Cancelled generation cannot resume');
  }

  /** An unpublished request may resume only while active and backed by textual exact inputs. */
  private async assertGenerationResumable(
    tx: Transaction,
    request: {
      id: string;
      resultVersionId: unknown;
      inputs: readonly ContentInput[];
      projectId?: ProjectId | undefined;
    }
  ): Promise<ResolvedContentInput[]> {
    if (request.resultVersionId !== null) return [];

    await this.assertGenerationActive(tx, request.id);

    return this.validateContentInputsInTransaction(tx, request.inputs, request.projectId, true);
  }

  private async emitGenerationRequested(
    tx: Transaction,
    value: {
      eventId: string;
      requestId: string;
      projectId: MaterialGeneration['projectId'];
      kind: MaterialGeneration['kind'];
    }
  ) {
    await this.outbox.emit(tx, {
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
      throw featureErrors.invalidInput('Written exam already gave a hint');

    const load = async () =>
      this.database.read(async (tx) =>
        this.validateContentInputsInTransaction(tx, inputs, projectId, true)
      );
    const pages = await load();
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
          searchSources: async (query) => {
            await load();
            searched.add(query.trim().toLowerCase());

            return catalog.search(query);
          }
        }
      );

      await load();

      return next;
    };
    const request = nextExamStep(step);

    if (request.kind === 'finish') {
      const recap = async () => this.examResult(request, await run(request, evidence));

      return recap().catch((error: unknown) => {
        if (error instanceof StudyError && error.reason === 'materials.unexpected_exam_turn')
          return recap();

        throw error;
      });
    }

    const next = await run(request, evidence);

    if (next.kind === 'unavailable' && step.kind === 'start' && step.topic) {
      const matches = searched.has(step.topic.trim().toLowerCase())
        ? []
        : catalog.search(step.topic).map(({ name, text }) => ({ name, preview: text }));

      if (matches.length > 0)
        return this.examResult(request, await run(request, [...evidence, ...matches]));
    }

    return this.examResult(request, next);
  }

  private requireExamTurn(
    result: WrittenExamResult,
    allowed: WrittenExamResult['kind'][]
  ): WrittenExamResult {
    if (!allowed.includes(result.kind)) throw featureErrors.unexpectedExamTurn();

    return result;
  }

  /** The turn kinds each step accepts; anything else is an unusable model answer. */
  private examResult(step: ExamStep, next: WrittenExamResult): WrittenExamResult {
    if (step.kind === 'start') return this.requireExamTurn(next, ['opening', 'unavailable']);

    if (step.kind === 'hint') return this.requireExamTurn(next, ['hint']);

    if (next.kind === 'summary') {
      if (next.understood ? step.history.length >= 2 : step.kind === 'finish') return next;

      throw featureErrors.unexpectedExamTurn();
    }

    if (step.kind !== 'answer' || next.kind !== 'question')
      throw featureErrors.unexpectedExamTurn();

    const question = comparableQuestion(next.question);

    if (step.history.some((turn) => comparableQuestion(turn.question) === question))
      throw featureErrors.unexpectedExamTurn();

    return next;
  }
}
