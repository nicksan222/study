import { Injectable } from '@nestjs/common';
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
  WrittenExamInput,
  WrittenExamResult
} from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';

@Injectable()
export class MaterialsService {
  get(id: MaterialId): MaterialDetailDto {
    throw new Error('Not implemented');
  }

  list(input: MaterialsInput): MaterialPage {
    throw new Error('Not implemented');
  }

  count(input: MaterialCountInput): bigint {
    throw new Error('Not implemented');
  }

  version(id: MaterialVersionId): MaterialVersionDetailDto {
    throw new Error('Not implemented');
  }

  versions(input: MaterialVersionsInput): MaterialVersionPage {
    throw new Error('Not implemented');
  }

  citations(input: MaterialCitationsInput): MaterialCitationPage {
    throw new Error('Not implemented');
  }

  create(input: CreateMaterialInput): MaterialDetailDto {
    throw new Error('Not implemented');
  }

  createVersion(input: CreateMaterialVersionInput): MaterialVersionDetailDto {
    throw new Error('Not implemented');
  }

  archive(id: MaterialId): MaterialDetailDto {
    throw new Error('Not implemented');
  }

  unarchive(id: MaterialId): MaterialDetailDto {
    throw new Error('Not implemented');
  }

  publishVersion(id: MaterialVersionId): MaterialVersionDetailDto {
    throw new Error('Not implemented');
  }

  setCitations(input: SetMaterialCitationsInput): MaterialCitation[] {
    throw new Error('Not implemented');
  }

  attach(input: AttachMaterialInput): AttachMaterialInput {
    throw new Error('Not implemented');
  }

  attachInTransaction(tx: Transaction, input: AttachMaterialInput): AttachMaterialInput {
    throw new Error('Not implemented');
  }

  exportMaterialVersion(input: ExportMaterialVersionInput): MaterialVersionFile {
    throw new Error('Not implemented');
  }

  contentInput(input: ContentInput): ResolvedContentInput {
    throw new Error('Not implemented');
  }

  validateContentInputsInTransaction(
    tx: Transaction,
    inputs: readonly ContentInput[],
    projectId?: ProjectId,
    textual?: boolean
  ): ResolvedContentInput[] {
    throw new Error('Not implemented');
  }

  validateBackup(tx: Transaction): void {
    throw new Error('Not implemented');
  }

  activeMaterialGenerations(input: ActiveMaterialGenerationsInput): MaterialGenerationSnapshot[] {
    throw new Error('Not implemented');
  }

  materialGeneration(input: {
    requestId: string;
    eventId?: string;
    verifyOnly?: boolean;
  }): MaterialGenerationSnapshot {
    throw new Error('Not implemented');
  }

  requestMaterialGeneration(input: MaterialGenerationInput): MaterialGeneration {
    throw new Error('Not implemented');
  }

  requestMaterialGenerationAttemptOnce(input: {
    requestId: string;
    generationEventId: string;
    request: MaterialGenerationInput;
  }): MaterialGenerationSnapshot {
    throw new Error('Not implemented');
  }

  cancelMaterialGeneration(requestId: string): Promise<MaterialGenerationSnapshot> {
    throw new Error('Not implemented');
  }

  retryMaterialGeneration(input: RetryMaterialGenerationInput): MaterialGenerationSnapshot {
    throw new Error('Not implemented');
  }

  materialGenerationHistory(input: {
    requestId: string;
    snapshot?: MaterialGenerationHistoryReferences;
  }): MaterialGenerationHistory {
    throw new Error('Not implemented');
  }

  openGenerationScope(input: { scopeId: string; projectId: ProjectId }): void {
    throw new Error('Not implemented');
  }

  closeGenerationScopeInTransaction(
    tx: Transaction,
    input: { scopeId: string; projectId: ProjectId }
  ): void {
    throw new Error('Not implemented');
  }

  publishMaterialGeneration(publication: MaterialGenerationPublication): MaterialVersionId {
    throw new Error('Not implemented');
  }

  notifyMaterialGenerationFailed(input: {
    requestId: string;
    generationEventId: string;
    errorKind: ErrorKind;
  }): void {
    throw new Error('Not implemented');
  }

  writtenExam(input: WrittenExamInput): Promise<WrittenExamResult> {
    throw new Error('Not implemented');
  }

  previewHistoryPrune(scope: HistoryScope): Promise<HistoryPreview> {
    throw new Error('Not implemented');
  }

  requestHistoryPrune(input: RequestHistoryPrune): Promise<HistoryPrune> {
    throw new Error('Not implemented');
  }

  historyPrune(operationId: string): HistoryPrune {
    throw new Error('Not implemented');
  }

  retryHistoryPrune(operationId: string): HistoryPrune {
    throw new Error('Not implemented');
  }

  materialHistoryExecutions(operationId: string): void {
    throw new Error('Not implemented');
  }

  finishMaterialHistory(input: { operationId: string; attempt: number }): HistoryPrune {
    throw new Error('Not implemented');
  }

  failMaterialHistory(input: {
    operationId: string;
    attempt: number;
    errorKind: ErrorKind;
  }): HistoryPrune {
    throw new Error('Not implemented');
  }

  previewDeletion(materialId: MaterialId): Promise<MaterialDeletionPreview> {
    throw new Error('Not implemented');
  }

  requestDeletion(input: RequestMaterialDeletion): Promise<MaterialDeletion> {
    throw new Error('Not implemented');
  }

  deletion(materialId: MaterialId): MaterialDeletion {
    throw new Error('Not implemented');
  }

  retryDeletion(materialId: MaterialId): MaterialDeletion {
    throw new Error('Not implemented');
  }

  materialDeletionExecutions(materialId: MaterialId): void {
    throw new Error('Not implemented');
  }

  finishMaterialDeletion(input: { materialId: MaterialId; attempt: number }): MaterialDeletion {
    throw new Error('Not implemented');
  }

  failMaterialDeletion(input: {
    materialId: MaterialId;
    attempt: number;
    errorKind: ErrorKind;
  }): MaterialDeletion {
    throw new Error('Not implemented');
  }
}
