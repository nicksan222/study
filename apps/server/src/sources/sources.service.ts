import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import {
  detectedMime,
  documentSchema,
  isDelimitedSource,
  Language,
  sniff,
  StudyError,
  textConversionInputSchema
} from '@study/contracts';
import type {
  AddLinkInput,
  Anchor,
  ContentSnapshotId,
  ConversionStrategy,
  CorrectBlockInput,
  CountSourcesInput,
  CreateSourceInput,
  CurrentExtractionInput,
  Document,
  ExactExtraction,
  ExactExtractionInput,
  ExtractionHistoryInput,
  ExtractionPage,
  ImportCapability,
  ImportCapabilityInput,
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
  SourceDeletionPreview,
  SourceExport,
  SourceHistoryInput,
  SourceHistoryPreview,
  SourceHistoryRetire,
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
  SourcePublicationRequested,
  WorkflowEventType
} from '@study/contracts';
import { text } from '@study/localization';
import type { StaticMessageKey } from '@study/localization';

import type { AgentBase, AgentInput, AgentOutput } from '../core/ai/agent.base.ts';
import { AI_CREDENTIALS, AI_PREFERENCES } from '../core/ai/ai.tokens.ts';
import type { AiCredentials, AiPreferences } from '../core/ai/ai.tokens.ts';
import { Clock } from '../core/clock/clock.service.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import type { AgentRunOwner } from '../core/workflows/agent-progress.service.ts';
import { WorkflowControlService } from '../core/workflows/workflow-control.service.ts';
import { WorkflowRetirementService } from '../core/workflows/workflow-retirement.service.ts';
import { PdfTextConversionAgent } from './agents/pdf-text-conversion.agent.ts';
import { TextConversionAgent } from './agents/text-conversion.agent.ts';
import { VisionTranscriptionAgent } from './agents/vision-transcription.agent.ts';
import { delimitedPreview } from './decoders/attachment-preview.decoder.ts';
import { decoderPath } from './decoders/capability.decoder.ts';
import { checkInput, DEFAULT_MAX_BYTES } from './decoders/common.decoder.ts';
import { validateLink } from './decoders/link.decoder.ts';
import { decodePdf } from './decoders/pdf.decoder.ts';
import { validateRecordingImport } from './decoders/recording.decoder.ts';
import { decodeText } from './decoders/text.decoder.ts';
import { visionDocument } from './decoders/vision.decoder.ts';
import { sameBytes, SourcesRepository } from './sources.repository.ts';

export type ConversionInput = { kind: 'text'; text: string } | { kind: 'pdf'; bytes: Uint8Array };

/** Runs a conversion agent for the caller, which owns cancellation and progress. */
export type ConversionContext = {
  generate: <A extends AgentBase>(agent: Type<A>, input: AgentInput<A>) => Promise<AgentOutput<A>>;
};

export type ConversionStrategyDescription = {
  id: string;
  label: StaticMessageKey;
  supportedInputs: ConversionInput['kind'][];
};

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

const MAX_CONVERTED_TEXT = 100_000;

const publicationEvents: WorkflowEventType[] = [
  'SourceProcessingRequested',
  'SourceCorrectionRequested',
  'SourceIndexed',
  'SourceProcessingFailed'
];

const conversionStrategies: readonly ConversionStrategyDescription[] = [
  { id: 'chatgpt', label: 'ConversionChatGpt', supportedInputs: ['text', 'pdf'] }
];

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

function convertedDocument(value: Document): Document {
  const document = documentSchema.parse(value);
  const size = document.blocks.reduce((total, block) => total + block.text.length, 0);

  if (!size || size > MAX_CONVERTED_TEXT)
    throw new StudyError('invalid_input', 'Conversion returned empty or oversized text');

  return document;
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
    private readonly retirement: WorkflowRetirementService,
    private readonly control: WorkflowControlService,
    @Optional() @Inject(AI_CREDENTIALS) private readonly credentials?: AiCredentials,
    @Optional() @Inject(AI_PREFERENCES) private readonly preferences?: AiPreferences
  ) {}

  async conversionStrategies(): Promise<ConversionStrategy[]> {
    const language = (await this.preferences?.language()) ?? Language.ENGLISH;
    const locale = language === Language.ITALIAN ? 'italian' : 'english';

    return conversionStrategies.map((strategy) => ({
      id: strategy.id,
      name: text(locale, strategy.label),
      supportedInputs: [...strategy.supportedInputs]
    }));
  }

  conversionStrategy(id: string): ConversionStrategyDescription {
    const strategy = conversionStrategies.find((item) => item.id === id);

    if (!strategy) throw new StudyError('unsupported', 'Conversion strategy is unavailable');

    return strategy;
  }

  conversionStrategyForInput(
    preferredId: string,
    kind: ConversionInput['kind']
  ): ConversionStrategyDescription {
    const strategy = this.conversionStrategy(preferredId);

    if (!strategy.supportedInputs.includes(kind))
      throw new StudyError('unsupported', 'No conversion strategy supports this input');

    return strategy;
  }

  /** Converts pasted text or a PDF into a document with the strategy's agents. */
  async convertDocument(
    strategyId: string,
    input: ConversionInput,
    context: ConversionContext
  ): Promise<Document> {
    this.conversionStrategyForInput(strategyId, input.kind);

    if (input.kind === 'text') {
      if (!textConversionInputSchema.safeParse({ text: input.text }).success)
        throw new StudyError('invalid_input', 'Invalid conversion input');

      const markdown = await context.generate(TextConversionAgent, { text: input.text });

      return convertedDocument(
        decodeText({
          bytes: new TextEncoder().encode(markdown),
          kind: 'text',
          mime: 'text/markdown'
        })
      );
    }

    checkInput(input.bytes, DEFAULT_MAX_BYTES);
    const pageCount = await decodePdf(input.bytes).catch((cause: unknown) => {
      throw new StudyError('invalid_input', 'Cannot read PDF', { cause });
    });
    const transcription = await context.generate(PdfTextConversionAgent, {
      prompt: `Transcribe all ${pageCount} page(s) in order.`,
      data: input.bytes.toBase64(),
      mediaType: 'application/pdf'
    });
    let document: Document;

    try {
      document = visionDocument(transcription.pages, pageCount);
    } catch (cause) {
      throw new StudyError('invalid_input', 'Invalid PDF transcription', { cause });
    }

    return convertedDocument(document);
  }

  /** Transcribes one image into a single-page document with the vision agent. */
  async transcribeImage(
    image: { bytes: Uint8Array; mime: string },
    context: ConversionContext
  ): Promise<Document> {
    checkInput(image.bytes, DEFAULT_MAX_BYTES);

    const transcription = await context.generate(VisionTranscriptionAgent, {
      prompt: 'Transcribe all 1 page(s) in order.',
      data: image.bytes.toBase64(),
      mediaType: image.mime
    });

    return visionDocument(transcription.pages, 1);
  }

  decodeImportedMarkdown(bytes: Uint8Array): Document {
    return decodeText({ bytes, kind: 'text', mime: 'text/markdown' });
  }

  async importCapability(input: ImportCapabilityInput): Promise<ImportCapability> {
    const path = decoderPath(input);
    const account = this.credentials ? await this.credentials.account() : undefined;
    const authentication =
      account === undefined ? 'unavailable' : account?.refreshToken ? 'session_configured' : 'signed_out';

    return {
      kind: input.kind,
      recognized: input.kind !== 'other',
      status: path === 'none' || path === 'vision' ? 'unavailable' : 'supported',
      path,
      reason: path === 'none' ? 'no_decoder' : path === 'vision' ? 'provider_unverified' : 'local_decoder',
      provider: { authentication, capability: 'unverified' }
    };
  }

  get({ id }: SourceIdInput): Source {
    return this.database.read((tx) => this.repository.require(tx, id));
  }

  find({ id }: SourceIdInput): Source | null {
    return this.database.read((tx) => this.repository.find(tx, id));
  }

  /** `next` is the cursor for the following page, or null on the last page. */
  list(input: SourcePageInput): SourcePage {
    return this.database.read((tx) => {
      const items = this.repository.list(tx, input);
      const last = items.at(-1);
      const more =
        last !== undefined &&
        items.length === input.limit &&
        this.repository.list(tx, { ...input, limit: 1, before: last.id }).length > 0;

      return { items, next: more ? last.id : null };
    });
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

  archiveNoteInTransaction(tx: Transaction, input: SourceLink & { archivedAt: bigint | null }): void {
    this.repository.archiveNoteSource(tx, input);
  }

  belongsToProjectInTransaction(tx: Transaction, id: SourceId, projectId: ProjectId): boolean {
    return this.repository.belongsToProject(tx, id, projectId);
  }

  sourceInTransaction(tx: Transaction, id: SourceId): Source {
    return this.repository.require(tx, id);
  }

  /** The block a citation quotes, or null when the quote is not in that block of the source's extraction. */
  citationEvidenceInTransaction(tx: Transaction, input: CitationEvidenceInput): CitationEvidence | null {
    return this.repository.citationEvidence(tx, input);
  }

  validateBackup(tx: Transaction): boolean {
    return this.repository.validateBackup(tx);
  }

  previewHistory(input: SourceHistoryInput): SourceHistoryPreview {
    return this.database.read((tx) => this.repository.historyPreview(tx, input));
  }

  /** Retires unpinned extractions confirmed by a preview token and stops the runs that captured them. */
  async retireHistory(input: SourceHistoryRetire): Promise<SourceHistoryPreview> {
    const { preview, runs } = this.database.transaction(changes, (tx) => {
      const preview = this.repository.historyPreview(tx, input);

      if (preview.token !== input.token)
        throw new StudyError('invalid_input', 'Source history preview changed');

      if (preview.blockedSnapshotIds.length)
        throw new StudyError('invalid_input', 'Exact evidence retains source extraction history');

      const snapshotIds = preview.candidates.map((item) => item.snapshotId);
      const correlations = this.repository.extractionCorrelations(tx, input.sourceId, snapshotIds);
      const runs = [
        ...this.retirement.retire(tx, correlations.ids, publicationEvents),
        ...this.retirement.retire(tx, correlations.inputIds, ['SourceCorrectionRequested'])
      ];

      this.retirement.scrub(tx, correlations.ids);
      this.retirement.scrubCorrectionInputs(tx, correlations.inputIds);
      this.repository.retireExtractions(tx, input.sourceId, snapshotIds);

      if (snapshotIds.length) {
        const eventId = crypto.randomUUID();

        this.outbox.emit(tx, {
          type: 'SourceHistoryPruned',
          eventId,
          causationId: null,
          correlationId: eventId,
          inputVersion: 1,
          depth: 0,
          sourceId: input.sourceId,
          snapshotIds
        });
      }

      return { preview, runs };
    });

    await this.terminate(runs, 'Source history retired');

    return preview;
  }

  previewDeletion({ id }: SourceIdInput): SourceDeletionPreview {
    return this.database.read((tx) => this.repository.deletionPreview(tx, id));
  }

  /** Deletes the source with its revisions and extractions, retiring every run that carried them. */
  async delete({ id }: SourceIdInput): Promise<boolean> {
    const runs = this.database.transaction(changes, (tx) => {
      const correlations = this.repository.retirementCorrelations(tx, id);

      if (!this.repository.delete(tx, id)) return null;

      const runs = this.retirement.retire(tx, correlations, [
        ...publicationEvents,
        'SourceProjectChanged'
      ]);

      this.retirement.scrub(tx, correlations);
      const eventId = crypto.randomUUID();

      this.outbox.emit(tx, {
        type: 'SourceDeleted',
        eventId,
        causationId: null,
        correlationId: eventId,
        inputVersion: 1,
        depth: 0,
        sourceId: id
      });

      return runs;
    });

    if (runs === null) return false;

    await this.terminate(runs, 'Source deleted');

    return true;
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

  private async terminate(runs: readonly string[], reason: string): Promise<void> {
    await Promise.all(
      [...new Set(runs)].map(async (id) => {
        await this.control.terminate(id, reason);
        await this.control.result(id).catch(() => undefined);
      })
    );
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
