import { Injectable } from '@nestjs/common';
import type {
  AddLinkInput,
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
  SourcePublicationRequested
} from '@study/contracts';
import type { StaticMessageKey } from '@study/localization';

import type { AgentBase } from '../core/ai/agent.base.ts';
import type { Transaction } from '../core/database/database.service.ts';

export type ConversionInput = { kind: 'text'; text: string } | { kind: 'pdf'; bytes: Uint8Array };

export type ConversionContext = {
  generate: <Input, Output>(agent: AgentBase, input: Input) => Promise<Output>;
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
};

export type ImportedSource = { name: string; bytes: Uint8Array; projectId: ProjectId | null };

@Injectable()
export class SourcesService {
  conversionStrategies(): ConversionStrategy[] {
    throw new Error('Not implemented');
  }

  previewHistory(_input: SourceHistoryInput): SourceHistoryPreview {
    throw new Error('Not implemented');
  }

  retireHistory(_input: SourceHistoryRetire): Promise<SourceHistoryPreview> {
    throw new Error('Not implemented');
  }

  extractions(_input: ExtractionHistoryInput): ExtractionPage {
    throw new Error('Not implemented');
  }

  exportRevision(_input: RevisionExportInput): RevisionExport {
    throw new Error('Not implemented');
  }

  currentExtraction(_input: CurrentExtractionInput): ExactExtraction | null {
    throw new Error('Not implemented');
  }

  extraction(_input: ExactExtractionInput): ExactExtraction {
    throw new Error('Not implemented');
  }

  importCapability(_input: ImportCapabilityInput): Promise<ImportCapability> {
    throw new Error('Not implemented');
  }

  get(_input: SourceIdInput): Source {
    throw new Error('Not implemented');
  }

  preview(_input: SourcePreviewInput): SourcePreview {
    throw new Error('Not implemented');
  }

  sourceExport(_input: SourceIdInput): SourceExport {
    throw new Error('Not implemented');
  }

  find(_input: SourceIdInput): Source | null {
    throw new Error('Not implemented');
  }

  list(_input: SourcePageInput): SourcePage {
    throw new Error('Not implemented');
  }

  count(_input: CountSourcesInput): bigint {
    throw new Error('Not implemented');
  }

  sourceProcessing(_input: SourceIdInput): SourceProcessingJob {
    throw new Error('Not implemented');
  }

  addLink(_input: AddLinkInput): Source {
    throw new Error('Not implemented');
  }

  create(_input: CreateSourceInput): Source {
    throw new Error('Not implemented');
  }

  replaceSource(_input: ReplaceSourceInput): SourceProcessing {
    throw new Error('Not implemented');
  }

  correctBlock(_input: CorrectBlockInput): SourceProcessing {
    throw new Error('Not implemented');
  }

  previewDeletion(_input: SourceIdInput): SourceDeletionPreview {
    throw new Error('Not implemented');
  }

  delete(_input: SourceIdInput): Promise<boolean> {
    throw new Error('Not implemented');
  }

  requestProcessing(_input: RequestProcessingInput): SourceProcessing {
    throw new Error('Not implemented');
  }

  convertDocument(
    _strategyId: string,
    _input: ConversionInput,
    _context: ConversionContext
  ): Promise<Document> {
    throw new Error('Not implemented');
  }

  conversionStrategy(_id: string): ConversionStrategyDescription {
    throw new Error('Not implemented');
  }

  conversionStrategyForInput(
    _preferredId: string,
    _kind: ConversionInput['kind']
  ): ConversionStrategyDescription {
    throw new Error('Not implemented');
  }

  processingState(_id: SourceId): SourceProcessing {
    throw new Error('Not implemented');
  }

  setSourceProject(_input: SetSourceProjectInput): Source {
    throw new Error('Not implemented');
  }

  noteSources(_input: NoteSourcesInput): NoteSource[] {
    throw new Error('Not implemented');
  }

  noteSourceExtraction(_input: SourceLink): ExactExtraction | null {
    throw new Error('Not implemented');
  }

  importRecording(_input: RecordingImport): Source {
    throw new Error('Not implemented');
  }

  sourceSnapshot(_input: SourceSnapshotKey): SourceSnapshot {
    throw new Error('Not implemented');
  }

  sourceDocument(_id: SourceId): SourceDocument {
    throw new Error('Not implemented');
  }

  document(_input: HistoricalDocumentKey): SourceDocument {
    throw new Error('Not implemented');
  }

  noticeSourceProcessingFailure(_event: SourcePublicationRequested): void {
    throw new Error('Not implemented');
  }

  publishSourceDocument(_input: SourceDocumentPublication): ContentSnapshotId {
    throw new Error('Not implemented');
  }

  decodeImportedMarkdown(_bytes: Uint8Array): Document {
    throw new Error('Not implemented');
  }

  createImportedInTransaction(_tx: Transaction, _input: ImportedSource): Source {
    throw new Error('Not implemented');
  }

  currentExtractionInTransaction(_tx: Transaction, _id: SourceId): ExactExtraction | null {
    throw new Error('Not implemented');
  }

  belongsToProjectInTransaction(_tx: Transaction, _id: SourceId, _projectId: ProjectId): boolean {
    throw new Error('Not implemented');
  }

  sourceInTransaction(_tx: Transaction, _id: SourceId): Source {
    throw new Error('Not implemented');
  }

  extractionInTransaction(_tx: Transaction, _input: ExactExtractionInput): ExactExtraction {
    throw new Error('Not implemented');
  }

  archiveNoteInTransaction(
    _tx: Transaction,
    _input: SourceLink & { archivedAt: bigint | null }
  ): void {
    throw new Error('Not implemented');
  }

  attachInTransaction(_tx: Transaction, _input: SourceLink): void {
    throw new Error('Not implemented');
  }

  validateBackup(_tx: Transaction): boolean {
    throw new Error('Not implemented');
  }
}
