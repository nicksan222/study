import type {
  AddLinkInput,
  CorrectBlockInput,
  CountSourcesInput,
  CreateSourceInput,
  CurrentExtractionInput,
  ExactExtractionInput,
  ExtractionHistoryInput,
  ImportCapabilityInput,
  ReplaceSourceInput,
  RequestProcessingInput,
  RevisionExportInput,
  SourceHistoryInput,
  SourceHistoryRetire,
  SourceIdInput,
  SourcePageInput,
  SourcePreviewInput
} from '@study/contracts';

import { Contract } from '../core/rpc/contract.decorator.ts';
import type { ContractImplementation } from '../core/rpc/contract.decorator.ts';
import { SourcesService } from './sources.service.ts';

@Contract('sources')
export class SourcesController implements ContractImplementation<'sources'> {
  constructor(private readonly sources: SourcesService) {}

  conversionStrategies() {
    return this.sources.conversionStrategies();
  }

  previewHistory(input: SourceHistoryInput) {
    return this.sources.previewHistory(input);
  }

  retireHistory(input: SourceHistoryRetire) {
    return this.sources.retireHistory(input);
  }

  extractions(input: ExtractionHistoryInput) {
    return this.sources.extractions(input);
  }

  exportRevision(input: RevisionExportInput) {
    return this.sources.exportRevision(input);
  }

  currentExtraction(input: CurrentExtractionInput) {
    return this.sources.currentExtraction(input);
  }

  extraction(input: ExactExtractionInput) {
    return this.sources.extraction(input);
  }

  importCapability(input: ImportCapabilityInput) {
    return this.sources.importCapability(input);
  }

  get(input: SourceIdInput) {
    return this.sources.get(input);
  }

  preview(input: SourcePreviewInput) {
    return this.sources.preview(input);
  }

  sourceExport(input: SourceIdInput) {
    return this.sources.sourceExport(input);
  }

  find(input: SourceIdInput) {
    return this.sources.find(input);
  }

  list(input: SourcePageInput) {
    return this.sources.list(input);
  }

  count(input: CountSourcesInput) {
    return this.sources.count(input);
  }

  sourceProcessing(input: SourceIdInput) {
    return this.sources.sourceProcessing(input);
  }

  addLink(input: AddLinkInput) {
    return this.sources.addLink(input);
  }

  create(input: CreateSourceInput) {
    return this.sources.create(input);
  }

  replaceSource(input: ReplaceSourceInput) {
    return this.sources.replaceSource(input);
  }

  correctBlock(input: CorrectBlockInput) {
    return this.sources.correctBlock(input);
  }

  previewDeletion(input: SourceIdInput) {
    return this.sources.previewDeletion(input);
  }

  delete(input: SourceIdInput) {
    return this.sources.delete(input);
  }

  requestProcessing(input: RequestProcessingInput) {
    return this.sources.requestProcessing(input);
  }
}
