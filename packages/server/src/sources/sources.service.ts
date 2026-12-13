import { Injectable } from '@nestjs/common';

import { Clock } from '#core/clock/clock.service';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { OutboxService } from '#core/outbox/outbox.service';
import type { AgentRunOwner } from '#core/workflows/agent-progress.service';
import { WorkflowRetirementService } from '#core/workflows/workflow-retirement.service';

import type { SourcePublicationRequested } from '../api/events.ts';
import type { ContentSnapshotId, ProjectId, SourceId } from '../api/ids.ts';
import { delimitedPreview } from './decoders/attachment-preview.decoder.ts';
import { validateLink } from './decoders/link.decoder.ts';
import { validateRecordingImport } from './decoders/recording.decoder.ts';
import type {
  CurrentExtractionInput,
  ExactExtractionInput,
  ExtractionHistoryInput,
  RevisionExportInput
} from './dto/extraction-inputs.dto.ts';
import type { NoteSourcesInput } from './dto/list-note-sources.dto.ts';
import type { CountSourcesInput, SourcePageInput } from './dto/list-sources.dto.ts';
import type { SourcePreviewInput } from './dto/preview-source.dto.ts';
import type {
  AddLinkInput,
  CorrectBlockInput,
  CreateSourceInput,
  ReplaceSourceInput,
  RequestProcessingInput,
  SetSourceProjectInput,
  SourceIdInput
} from './dto/source-inputs.dto.ts';
import type {
  ExactExtraction,
  ExtractionPage,
  RevisionExport
} from './entities/extraction.entity.ts';
import type { NoteSource, SourceLink } from './entities/note-source.entity.ts';
import type { SourcePreview } from './entities/source-preview.entity.ts';
import type { SourceProcessing, SourceProcessingJob } from './entities/source-processing.entity.ts';
import type { Source, SourceExport, SourcePage } from './entities/source.entity.ts';
import * as featureErrors from './errors.ts';
import { sameBytes, SourcesRepository } from './sources.repository.ts';
import type {
  RecordingImport,
  SourceSnapshotKey,
  SourceSnapshot,
  SourceDocument,
  HistoricalDocumentKey,
  SourceDocumentPublication,
  ImportedSource,
  CitationEvidenceInput,
  CitationEvidence
} from './sources.service.types.ts';
import { isDelimitedSource } from './support/preview.shared.ts';
import { sniff } from './support/sniff.shared.ts';

export { SourceRetirementService } from './retirement/source-retirement.service.ts';
export { SourceConversionService } from './source-conversion.service.ts';

const changes = ['sources'] as const;

const MAX_PREVIEW_BYTES = 2 * 1024 * 1024;

function requestedEvent(
  sourceId: SourceId,
  revision: number,
  requestId: string,
  causationId: string | null = null
) {
  return {
    type: 'SourceProcessingRequested' as const,
    eventId: crypto.randomUUID(),
    causationId,
    correlationId: requestId,
    inputVersion: revision,
    depth: causationId === null ? 0 : 1,
    sourceId,
    requestId
  };
}

/**
 * Uploaded files, links and recordings with their originals, revisions and extracted documents.
 * Commits processing requests through the outbox; extraction runs in the source workflows.
 */
@Injectable()
export class SourcesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: SourcesRepository,
    private readonly clock: Clock,
    private readonly outbox: OutboxService,
    private readonly retirement: WorkflowRetirementService
  ) {}

  get({ id }: SourceIdInput): Promise<Source> {
    return this.database.read((tx) => this.repository.require(tx, id));
  }

  find({ id }: SourceIdInput): Promise<Source | null> {
    return this.database.read((tx) => this.repository.find(tx, id));
  }

  /** `next` is the cursor for the following page, or null on the last page. */
  list(input: SourcePageInput): Promise<SourcePage> {
    return this.database.read((tx) => this.repository.list(tx, input));
  }

  count(input: CountSourcesInput): Promise<bigint> {
    return this.database.read((tx) => this.repository.count(tx, input));
  }

  /** A bounded table preview of a delimited upload. */
  async preview({ id }: SourcePreviewInput): Promise<SourcePreview> {
    return this.database.read(async (tx) => {
      const source = await this.repository.require(tx, id);

      if (!isDelimitedSource(source)) return { kind: 'unavailable', reason: 'unsupported' };

      if (source.sizeBytes > MAX_PREVIEW_BYTES) return { kind: 'unavailable', reason: 'size' };

      return delimitedPreview(
        (await this.repository.original(tx, id)) ?? new Uint8Array(),
        source.mime
      );
    });
  }

  /** The current original bytes, for download. */
  async sourceExport({ id }: SourceIdInput): Promise<SourceExport> {
    return this.database.read(async (tx) => {
      const source = await this.repository.require(tx, id);
      const bytes = await this.repository.original(tx, id);

      if (!bytes) throw featureErrors.sourceRowNotFound();

      return { source, bytes };
    });
  }

  async exportRevision(input: RevisionExportInput): Promise<RevisionExport> {
    return this.database.read(async (tx) => {
      await this.repository.require(tx, input.sourceId);

      return this.repository.revisionExport(tx, input);
    });
  }

  sourceProcessing({ id }: SourceIdInput): Promise<SourceProcessingJob> {
    return this.database.read((tx) => this.repository.processingJob(tx, id));
  }

  processingState(id: SourceId): Promise<SourceProcessing> {
    return this.database.read((tx) => this.repository.requireProcessing(tx, id));
  }

  extraction(input: ExactExtractionInput): Promise<ExactExtraction> {
    return this.database.read((tx) => this.extractionInTransaction(tx, input));
  }

  async extractionInTransaction(
    tx: Transaction,
    input: ExactExtractionInput
  ): Promise<ExactExtraction> {
    await this.repository.require(tx, input.sourceId);

    return this.repository.extraction(tx, input);
  }

  currentExtraction({ id }: CurrentExtractionInput): Promise<ExactExtraction | null> {
    return this.database.read((tx) => this.currentExtractionInTransaction(tx, id));
  }

  async currentExtractionInTransaction(
    tx: Transaction,
    id: SourceId
  ): Promise<ExactExtraction | null> {
    await this.repository.require(tx, id);

    return this.repository.currentExtraction(tx, id);
  }

  async extractions(input: ExtractionHistoryInput): Promise<ExtractionPage> {
    return this.database.read(async (tx) => {
      await this.repository.require(tx, input.sourceId);

      return this.repository.extractions(tx, input);
    });
  }

  async sourceSnapshot({ id, revision }: SourceSnapshotKey): Promise<SourceSnapshot> {
    const snapshot = await this.database.read((tx) => this.repository.snapshot(tx, id, revision));

    if (!snapshot) throw featureErrors.sourceRevisionNotFound();

    return snapshot;
  }

  async sourceDocument(id: SourceId): Promise<SourceDocument> {
    const document = await this.database.read((tx) => this.repository.currentDocument(tx, id));

    if (!document) throw featureErrors.sourceDocumentNotFound();

    return document;
  }

  async document(input: HistoricalDocumentKey): Promise<SourceDocument> {
    const document = await this.database.read((tx) =>
      this.repository.historicalDocument(tx, input)
    );

    if (!document) throw featureErrors.sourceDocumentNotFound();

    return document;
  }

  create(input: CreateSourceInput): Promise<Source> {
    return this.database.transaction(changes, (tx) => this.upload(tx, input, 'attachment'));
  }

  async createImportedInTransaction(tx: Transaction, input: ImportedSource): Promise<Source> {
    return this.upload(tx, input, 'import');
  }

  async addLink(input: AddLinkInput): Promise<Source> {
    const uri = validateLink(input.url);

    return this.database.transaction(changes, async (tx) => {
      const requestId = crypto.randomUUID();
      const source = await this.repository.create(
        tx,
        {
          name: input.name ?? uri,
          kind: 'link',
          mime: 'text/uri-list',
          origin: 'web',
          projectId: input.projectId,
          uri,
          bytes: new TextEncoder().encode(uri),
          requestId
        },
        this.clock.unixSeconds()
      );

      await this.outbox.emit(tx, requestedEvent(source.id, 1, requestId));

      return source;
    });
  }

  /** Stores a new revision of the original and requests its extraction. */
  async replaceSource(input: ReplaceSourceInput): Promise<SourceProcessing> {
    const name = input.name.trim();
    const detected = sniff(name, input.bytes);

    return this.database.transaction(changes, async (tx) => {
      const requestId = crypto.randomUUID();
      const state = await this.repository.replace(tx, {
        id: input.id,
        expectedRevision: input.expectedRevision,
        requestId,
        bytes: input.bytes,
        name,
        kind: detected.kind,
        mime: detected.mime
      });

      await this.outbox.emit(tx, requestedEvent(input.id, state.revision, requestId));

      return state;
    });
  }

  /** Extracts the current revision again. */
  async requestProcessing(input: RequestProcessingInput): Promise<SourceProcessing> {
    return this.database.transaction(changes, async (tx) => {
      await this.repository.checkProcessing(tx, input.id, input.expectedRevision);
      const requestId = crypto.randomUUID();

      await this.repository.setRequest(tx, input.id, requestId);
      await this.outbox.emit(tx, requestedEvent(input.id, input.expectedRevision, requestId));

      return this.repository.requireProcessing(tx, input.id);
    });
  }

  /** Requests a learner correction of one block of the published extraction. */
  async correctBlock(input: CorrectBlockInput): Promise<SourceProcessing> {
    return this.database.transaction(changes, async (tx) => {
      const state = await this.repository.requireProcessing(tx, input.id);

      if (state.documentId !== input.documentId)
        throw featureErrors.invalidInput('source document is stale');

      if ((await this.repository.publishedRequest(tx, input.id)) !== state.requestId)
        throw featureErrors.invalidInput('source processing is pending');

      if ((await this.repository.blockText(tx, input.documentId, input.ordinal)) !== input.before)
        throw featureErrors.invalidInput('source block is stale');

      const requestId = crypto.randomUUID();

      await this.repository.setRequest(tx, input.id, requestId);
      await this.outbox.emit(tx, {
        type: 'SourceCorrectionRequested',
        eventId: crypto.randomUUID(),
        causationId: null,
        correlationId: requestId,
        inputVersion: state.revision,
        depth: 0,
        sourceId: input.id,
        requestId,
        documentId: input.documentId,
        ordinal: input.ordinal,
        before: input.before,
        after: input.after
      });

      return this.repository.requireProcessing(tx, input.id);
    });
  }

  /** Moves the source to another project, or out of every project. */
  async setSourceProject(input: SetSourceProjectInput): Promise<Source> {
    return this.database.transaction(['sources', 'projects'], async (tx) => {
      const source = await this.repository.find(tx, input.id);

      if (!source) throw featureErrors.sourceRowNotFound();

      if (source.projectId === input.projectId) return source;

      if (input.projectId !== null && !(await this.repository.projectExists(tx, input.projectId)))
        throw featureErrors.projectNotFound();

      await this.repository.setProject(tx, input.id, input.projectId);
      const state = await this.repository.requireProcessing(tx, input.id);
      const eventId = crypto.randomUUID();

      await this.outbox.emit(tx, {
        type: 'SourceProjectChanged',
        eventId,
        causationId: null,
        correlationId: eventId,
        inputVersion: state.revision,
        depth: 0,
        sourceId: input.id
      });

      if (state.documentId !== null) {
        const indexed = crypto.randomUUID();

        await this.outbox.emit(tx, {
          type: 'SourceIndexed',
          eventId: indexed,
          causationId: null,
          correlationId: indexed,
          inputVersion: state.revision,
          depth: 0,
          projectId: input.projectId,
          sourceId: input.id,
          documentId: state.documentId
        });
      }

      return this.repository.require(tx, input.id);
    });
  }

  /** Commits an extraction for the event's request; a repeated publication returns the stored one. */
  async publishSourceDocument({
    event,
    document,
    owner
  }: SourceDocumentPublication): Promise<ContentSnapshotId> {
    return this.database.transaction(changes, async (tx) => {
      if (owner) await this.retirement.assertActive(tx, owner);

      const source = await this.repository.require(tx, event.sourceId);
      const result = await this.repository.publish(
        tx,
        {
          id: event.sourceId,
          expectedRevision: event.inputVersion,
          requestId: event.requestId,
          document
        },
        this.clock.unixSeconds()
      );

      if (result.published)
        await this.outbox.emit(tx, {
          type: 'SourceIndexed',
          eventId: crypto.randomUUID(),
          causationId: event.eventId,
          correlationId: event.correlationId,
          inputVersion: event.inputVersion,
          depth: event.depth + 1,
          projectId: source.projectId,
          sourceId: event.sourceId,
          documentId: result.documentId
        });

      return result.documentId;
    });
  }

  /** Records once that the event's request failed, unless a newer request replaced it. */
  async noticeSourceProcessingFailure(
    event: SourcePublicationRequested,
    owner?: AgentRunOwner
  ): Promise<void> {
    await this.database.transaction(changes, async (tx) => {
      if (owner) await this.retirement.assertActive(tx, owner);

      const state = await this.repository.processing(tx, event.sourceId);

      if (state?.revision !== event.inputVersion || state.requestId !== event.requestId) return;

      const eventId = `source-failed/${event.eventId}`;

      if (await this.repository.eventExists(tx, eventId)) return;

      await this.outbox.emit(tx, {
        type: 'SourceProcessingFailed',
        eventId,
        causationId: event.eventId,
        correlationId: event.correlationId,
        inputVersion: event.inputVersion,
        depth: event.depth + 1,
        sourceId: event.sourceId,
        requestId: event.requestId
      });
    });
  }

  /** Imports a recorded WAV for a note once per request id. */
  async importRecording(input: RecordingImport): Promise<Source> {
    validateRecordingImport(input);
    const hash = new Bun.CryptoHasher('sha256')
      .update(
        JSON.stringify([
          input.requestId,
          String(input.projectId),
          String(input.noteId),
          input.name,
          input.durationMs
        ])
      )
      .update(input.bytes)
      .digest() as Uint8Array;

    return this.database.transaction(['sources', 'notes'], async (tx) => {
      if (!(await this.repository.noteExists(tx, input.noteId)))
        throw featureErrors.invalidInput('recording note does not belong to project');

      const receipt = await this.repository.recordingReceipt(tx, input.requestId);

      if (receipt) {
        if (!sameBytes(receipt.hash, hash))
          throw featureErrors.invalidInput('recording request differs from its receipt');

        const source = await this.repository.find(tx, receipt.sourceId);

        if (!source) throw featureErrors.invalidInput('recording source was deleted');

        return source;
      }

      const source = await this.repository.create(
        tx,
        {
          name: input.name,
          kind: 'audio',
          mime: 'audio/wav',
          origin: 'recording',
          projectId: input.projectId,
          uri: null,
          bytes: input.bytes,
          requestId: input.requestId
        },
        this.clock.unixSeconds()
      );

      await this.repository.saveRecordingReceipt(tx, {
        requestId: input.requestId,
        projectId: input.projectId,
        noteId: input.noteId,
        sourceId: source.id,
        hash,
        durationMs: input.durationMs
      });
      await this.outbox.emit(tx, requestedEvent(source.id, 1, input.requestId, input.requestId));

      return source;
    });
  }

  noteSources(input: NoteSourcesInput): Promise<NoteSource[]> {
    return this.database.read((tx) => this.repository.noteSources(tx, input));
  }

  async noteSourceExtraction(input: SourceLink): Promise<ExactExtraction | null> {
    return this.database.read(async (tx) => {
      if (!(await this.repository.noteHasSource(tx, input)))
        throw featureErrors.noteItemUnavailable();

      return this.repository.currentExtraction(tx, input.sourceId);
    });
  }

  async attachInTransaction(tx: Transaction, input: SourceLink): Promise<void> {
    await this.repository.require(tx, input.sourceId);
    await this.repository.attach(tx, input);
  }

  async archiveNoteInTransaction(
    tx: Transaction,
    input: SourceLink & { archivedAt: bigint | null }
  ): Promise<void> {
    await this.repository.archiveNoteSource(tx, input);
  }

  belongsToProjectInTransaction(
    tx: Transaction,
    id: SourceId,
    projectId: ProjectId
  ): Promise<boolean> {
    return this.repository.belongsToProject(tx, id, projectId);
  }

  sourceInTransaction(tx: Transaction, id: SourceId): Promise<Source> {
    return this.repository.require(tx, id);
  }

  /** The block a citation quotes, or null when the quote is not in that block of the source's extraction. */
  citationEvidenceInTransaction(
    tx: Transaction,
    input: CitationEvidenceInput
  ): Promise<CitationEvidence | null> {
    return this.repository.citationEvidence(tx, input);
  }

  private async upload(
    tx: Transaction,
    input: { name: string; bytes: Uint8Array; projectId: ProjectId | null },
    origin: 'attachment' | 'import'
  ): Promise<Source> {
    const detected = sniff(input.name, input.bytes);
    const requestId = crypto.randomUUID();
    const source = await this.repository.create(
      tx,
      {
        name: input.name,
        kind: detected.kind,
        mime: detected.mime,
        origin,
        projectId: input.projectId,
        uri: null,
        bytes: input.bytes,
        requestId
      },
      this.clock.unixSeconds()
    );

    await this.outbox.emit(tx, requestedEvent(source.id, 1, requestId));

    return source;
  }
}
