import { Contract } from '#core/rpc/contract.decorator';
import type { ContractImplementation } from '#core/rpc/contract.decorator';
import { Input } from '#core/rpc/input.decorator';

import type { ImportCapabilityInput } from './dto/check-import-capability.dto.ts';
import type {
  CurrentExtractionInput,
  ExactExtractionInput,
  ExtractionHistoryInput,
  RevisionExportInput
} from './dto/extraction-inputs.dto.ts';
import type { CountSourcesInput, SourcePageInput } from './dto/list-sources.dto.ts';
import type { SourcePreviewInput } from './dto/preview-source.dto.ts';
import type { SourceHistoryInput, SourceHistoryRetire } from './dto/retire-source-history.dto.ts';
import type {
  AddLinkInput,
  CorrectBlockInput,
  CreateSourceInput,
  ReplaceSourceInput,
  RequestProcessingInput,
  SourceIdInput
} from './dto/source-inputs.dto.ts';
import { LinkInputPipe } from './pipes/link-input.pipe.ts';
import {
  SourceConversionService,
  SourceRetirementService,
  SourcesService
} from './sources.service.ts';

@Contract('sources')
export class SourcesController implements ContractImplementation<'sources'> {
  constructor(
    private readonly sources: SourcesService,
    private readonly conversion: SourceConversionService,
    private readonly retirement: SourceRetirementService
  ) {}

  conversionStrategies() {
    return this.conversion.conversionStrategies();
  }

  previewHistory(input: SourceHistoryInput) {
    return this.retirement.previewHistory(input);
  }

  retireHistory(input: SourceHistoryRetire) {
    return this.retirement.retireHistory(input);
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
    return this.conversion.importCapability(input);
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

  addLink(@Input(new LinkInputPipe()) input: AddLinkInput) {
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
    return this.retirement.previewDeletion(input);
  }

  delete(input: SourceIdInput) {
    return this.retirement.delete(input);
  }

  requestProcessing(input: RequestProcessingInput) {
    return this.sources.requestProcessing(input);
  }
}
