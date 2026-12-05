import { Injectable } from '@nestjs/common';
import { detectedMime, isDelimitedSource, sniff, StudyError } from '@study/contracts';
import type {
  AddLinkInput,
  Anchor,
  ContentSnapshotId,
  CorrectBlockInput,
  CountSourcesInput,
  CreateSourceInput,
  CurrentExtractionInput,
  Document,
  ExactExtraction,
  ExactExtractionInput,
  ExtractionHistoryInput,
  ExtractionPage,
  NoteId,
  NoteSource,
  NoteSourcesInput,
  ProjectId,
  ReplaceSourceInput,
  RequestProcessingInput,
  RevisionExport,
  RevisionExportInput,
  SetSourceProjectInput,
  Source,
  SourceExport,
  SourceId,
  SourceIdInput,
  SourceKind,
  SourceLink,
  SourcePage,
  SourcePageInput,
  SourcePreview,
  SourcePreviewInput,
  SourceProcessing,
  SourceProcessingJob,
  SourcePublicationRequested
} from '@study/contracts';

import { Clock } from '../core/clock/clock.service.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import type { AgentRunOwner } from '../core/workflows/agent-progress.service.ts';
import { WorkflowRetirementService } from '../core/workflows/workflow-retirement.service.ts';
import { delimitedPreview } from './decoders/attachment-preview.decoder.ts';
import { validateLink } from './decoders/link.decoder.ts';
import { validateRecordingImport } from './decoders/recording.decoder.ts';
import { sameBytes, SourcesRepository } from './sources.repository.ts';

export { SourceRetirementService } from './source-retirement.service.ts';
export { SourceConversionService } from './source-conversion.service.ts';
export type { ConversionContext } from './source-conversion.service.ts';

export type RecordingImport = {
  requestId: string;
  projectId: ProjectId | null;
  noteId: NoteId;
  name: string;
  bytes: Uint8Array;
  durationMs: number;
};

export type SourceSnapshotKey = { id: SourceId; revision: number };

export type SourceSnapshot = {
  revision: number;
  bytes: Uint8Array;
  kind: SourceKind;
  mime: string;
  uri: string | null;
};

export type SourceDocument = { id: ContentSnapshotId; document: Document };

export type HistoricalDocumentKey = {
  id: ContentSnapshotId;
  sourceId: SourceId;
  projectId: ProjectId | null;
};

export type SourceDocumentPublication = {
  event: SourcePublicationRequested;
  document: Document;
  /** The workflow step publishing the document; a superseded attempt cannot commit. */
  owner?: AgentRunOwner;
};

export type ImportedSource = { name: string; bytes: Uint8Array; projectId: ProjectId | null };

/** A quoted passage of one block in an extraction the source owns. */
export type CitationEvidenceInput = {
  sourceId: SourceId;
  documentId: ContentSnapshotId;
  blockOrdinal: number;
  quote: string;
};

export type CitationEvidence = { sourceName: string; blockId: string; anchor: Anchor };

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

  get({ id }: SourceIdInput): Source {
    return this.database.read((tx) => this.repository.require(tx, id));
  }

  find({ id }: SourceIdInput): Source | null {
    return this.database.read((tx) => this.repository.find(tx, id));
  }

  /** `next` is the cursor for the following page, or null on the last page. */
  list(input: SourcePageInput): SourcePage {
    return this.database.read((tx) => this.repository.list(tx, input));
  }

  count(input: CountSourcesInput): bigint {
    return this.database.read((tx) => this.repository.count(tx, input));
  }

  /** A bounded table preview of a delimited upload. */
  preview({ id }: SourcePreviewInput): SourcePreview {
    return this.database.read((tx) => {
      const source = this.repository.require(tx, id);

      if (!isDelimitedSource(source)) return { kind: 'unavailable', reason: 'unsupported' };

      if (source.sizeBytes > MAX_PREVIEW_BYTES) return { kind: 'unavailable', reason: 'size' };

      return delimitedPreview(this.repository.original(tx, id) ?? new Uint8Array(), source.mime);
    });
  }

  /** The current original bytes, for download. */
  sourceExport({ id }: SourceIdInput): SourceExport {
    return this.database.read((tx) => {
      const source = this.repository.require(tx, id);
      const bytes = this.repository.original(tx, id);

      if (!bytes) throw new StudyError('not_found', 'source not found');

      return { source, bytes };
    });
  }

  exportRevision(input: RevisionExportInput): RevisionExport {
    return this.database.read((tx) => {
      this.repository.require(tx, input.sourceId);

      return this.repository.revisionExport(tx, input);
    });
  }

  sourceProcessing({ id }: SourceIdInput): SourceProcessingJob {
    return this.database.read((tx) => this.repository.processingJob(tx, id));
  }

  processingState(id: SourceId): SourceProcessing {
    return this.database.read((tx) => this.repository.requireProcessing(tx, id));
  }

  extraction(input: ExactExtractionInput): ExactExtraction {
    return this.database.read((tx) => this.extractionInTransaction(tx, input));
  }

  extractionInTransaction(tx: Transaction, input: ExactExtractionInput): ExactExtraction {
    this.repository.require(tx, input.sourceId);

    return this.repository.extraction(tx, input);
  }

  currentExtraction({ id }: CurrentExtractionInput): ExactExtraction | null {
    return this.database.read((tx) => this.currentExtractionInTransaction(tx, id));
  }

  currentExtractionInTransaction(tx: Transaction, id: SourceId): ExactExtraction | null {
    this.repository.require(tx, id);

    return this.repository.currentExtraction(tx, id);
  }

  extractions(input: ExtractionHistoryInput): ExtractionPage {
    return this.database.read((tx) => {
      this.repository.require(tx, input.sourceId);

      return this.repository.extractions(tx, input);
    });
  }

  sourceSnapshot({ id, revision }: SourceSnapshotKey): SourceSnapshot {
    const snapshot = this.database.read((tx) => this.repository.snapshot(tx, id, revision));

    if (!snapshot) throw new StudyError('not_found', 'source revision not found');

    return snapshot;
  }

  sourceDocument(id: SourceId): SourceDocument {
    const document = this.database.read((tx) => this.repository.currentDocument(tx, id));

    if (!document) throw new StudyError('not_found', 'source document not found');

    return document;
  }

  document(input: HistoricalDocumentKey): SourceDocument {
    const document = this.database.read((tx) => this.repository.historicalDocument(tx, input));

    if (!document) throw new StudyError('not_found', 'source document not found');

    return document;
  }

  create(input: CreateSourceInput): Source {
    return this.database.transaction(changes, (tx) => this.upload(tx, input, 'attachment'));
  }

  createImportedInTransaction(tx: Transaction, input: ImportedSource): Source {
    return this.upload(tx, input, 'import');
  }

  addLink(input: AddLinkInput): Source {
    const uri = validateLink(input.url);

    return this.database.transaction(changes, (tx) => {
      const requestId = crypto.randomUUID();
      const source = this.repository.create(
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

      this.outbox.emit(tx, requestedEvent(source.id, 1, requestId));

      return source;
    });
  }

  /** Stores a new revision of the original and requests its extraction. */
  replaceSource(input: ReplaceSourceInput): SourceProcessing {
    const name = input.name.trim();
    const detected = sniff(name, input.bytes);

    return this.database.transaction(changes, (tx) => {
      const requestId = crypto.randomUUID();
      const state = this.repository.replace(tx, {
        id: input.id,
        expectedRevision: input.expectedRevision,
        requestId,
        bytes: input.bytes,
        name,
        kind: detected.kind,
        mime: detected.mime
      });

      this.outbox.emit(tx, requestedEvent(input.id, state.revision, requestId));

      return state;
    });
  }

  /** Extracts the current revision again. */
  requestProcessing(input: RequestProcessingInput): SourceProcessing {
    return this.database.transaction(changes, (tx) => {
      this.repository.checkProcessing(tx, input.id, input.expectedRevision);
      const requestId = crypto.randomUUID();

      this.repository.setRequest(tx, input.id, requestId);
      this.outbox.emit(tx, requestedEvent(input.id, input.expectedRevision, requestId));

      return this.repository.requireProcessing(tx, input.id);
    });
  }

  /** Requests a learner correction of one block of the published extraction. */
  correctBlock(input: CorrectBlockInput): SourceProcessing {
    return this.database.transaction(changes, (tx) => {
      const state = this.repository.requireProcessing(tx, input.id);

      if (state.documentId !== input.documentId)
        throw new StudyError('invalid_input', 'source document is stale');

      if (this.repository.publishedRequest(tx, input.id) !== state.requestId)
        throw new StudyError('invalid_input', 'source processing is pending');

      if (this.repository.blockText(tx, input.documentId, input.ordinal) !== input.before)
        throw new StudyError('invalid_input', 'source block is stale');

      const requestId = crypto.randomUUID();

      this.repository.setRequest(tx, input.id, requestId);
      this.outbox.emit(tx, {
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
  setSourceProject(input: SetSourceProjectInput): Source {
    return this.database.transaction(['sources', 'projects'], (tx) => {
      const source = this.repository.find(tx, input.id);

      if (!source) throw new StudyError('not_found', 'source not found');

      if (source.projectId === input.projectId) return source;

      if (input.projectId !== null && !this.repository.projectExists(tx, input.projectId))
        throw new StudyError('not_found', 'project not found');

      this.repository.setProject(tx, input.id, input.projectId);
      const state = this.repository.requireProcessing(tx, input.id);
      const eventId = crypto.randomUUID();

      this.outbox.emit(tx, {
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

        this.outbox.emit(tx, {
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
  publishSourceDocument({ event, document, owner }: SourceDocumentPublication): ContentSnapshotId {
    return this.database.transaction(changes, (tx) => {
      if (owner) this.retirement.assertActive(tx, owner);

      const source = this.repository.require(tx, event.sourceId);
      const result = this.repository.publish(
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
        this.outbox.emit(tx, {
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
  noticeSourceProcessingFailure(event: SourcePublicationRequested, owner?: AgentRunOwner): void {
    this.database.transaction(changes, (tx) => {
      if (owner) this.retirement.assertActive(tx, owner);

      const state = this.repository.processing(tx, event.sourceId);

      if (state?.revision !== event.inputVersion || state.requestId !== event.requestId) return;

      const eventId = `source-failed/${event.eventId}`;

      if (this.repository.eventExists(tx, eventId)) return;

      this.outbox.emit(tx, {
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
  importRecording(input: RecordingImport): Source {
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

    return this.database.transaction(['sources', 'notes'], (tx) => {
      if (!this.repository.noteExists(tx, input.noteId))
        throw new StudyError('invalid_input', 'recording note does not belong to project');

      const receipt = this.repository.recordingReceipt(tx, input.requestId);

      if (receipt) {
        if (!sameBytes(receipt.hash, hash))
          throw new StudyError('invalid_input', 'recording request differs from its receipt');

        const source = this.repository.find(tx, receipt.sourceId);

        if (!source) throw new StudyError('invalid_input', 'recording source was deleted');

        return source;
      }

      const source = this.repository.create(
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

      this.repository.saveRecordingReceipt(tx, {
        requestId: input.requestId,
        projectId: input.projectId,
        noteId: input.noteId,
        sourceId: source.id,
        hash,
        durationMs: input.durationMs
      });
      this.outbox.emit(tx, requestedEvent(source.id, 1, input.requestId, input.requestId));

      return source;
    });
  }

  noteSources(input: NoteSourcesInput): NoteSource[] {
    return this.database.read((tx) => this.repository.noteSources(tx, input));
  }

  noteSourceExtraction(input: SourceLink): ExactExtraction | null {
    return this.database.read((tx) => {
      if (!this.repository.noteHasSource(tx, input))
        throw new StudyError('not_found', 'Note item is unavailable');

      return this.repository.currentExtraction(tx, input.sourceId);
    });
  }

  attachInTransaction(tx: Transaction, input: SourceLink): void {
    this.repository.require(tx, input.sourceId);
    this.repository.attach(tx, input);
  }

  archiveNoteInTransaction(
    tx: Transaction,
    input: SourceLink & { archivedAt: bigint | null }
  ): void {
    this.repository.archiveNoteSource(tx, input);
  }

  belongsToProjectInTransaction(tx: Transaction, id: SourceId, projectId: ProjectId): boolean {
    return this.repository.belongsToProject(tx, id, projectId);
  }

  sourceInTransaction(tx: Transaction, id: SourceId): Source {
    return this.repository.require(tx, id);
  }

  /** The block a citation quotes, or null when the quote is not in that block of the source's extraction. */
  citationEvidenceInTransaction(
    tx: Transaction,
    input: CitationEvidenceInput
  ): CitationEvidence | null {
    return this.repository.citationEvidence(tx, input);
  }

  private upload(
    tx: Transaction,
    input: { name: string; bytes: Uint8Array; projectId: ProjectId | null },
    origin: 'attachment' | 'import'
  ): Source {
    const detected = sniff(input.name, input.bytes);
    const requestId = crypto.randomUUID();
    const source = this.repository.create(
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

    this.outbox.emit(tx, requestedEvent(source.id, 1, requestId));

    return source;
  }
}

/** The kind and mime to decode `bytes` as: content sniffing wins unless it only found plain text. */
export function decodingKind(
  name: string,
  bytes: Uint8Array,
  mime: string,
  fetchedMime?: string
): { kind: SourceKind; mime: string } {
  const detected = sniff(name, bytes);
  const declared = detectedMime(mime);
  const chosen =
    detected.kind !== 'other' && (detected.kind !== 'text' || declared.kind === 'other')
      ? detected
      : declared;

  if (fetchedMime === 'text/html' && ['text', 'code', 'other'].includes(detected.kind))
    return { kind: 'web', mime: 'text/html' };

  return { kind: chosen.kind, mime: chosen.mime };
}
