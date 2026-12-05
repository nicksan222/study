import type {
  ApplyProposalInput,
  ArchivePageInput,
  CountPagesInput,
  CreatePageInput,
  DeletePageInput,
  KeepProposalInput,
  ListMergesInput,
  ListPagesInput,
  ListVersionsInput,
  MergeRequest,
  PageHistoryInput,
  PageKey,
  PageLink,
  PageMetadataInput,
  ProposalKey,
  RestorePageInput,
  RetirePageHistoryInput,
  RetryTransformInput,
  SavePageInput,
  SourceCopyInput,
  StudyNotesRequest,
  TransformKey,
  TransformRequest,
  VersionKey
} from '@study/contracts';

import { RequiresAccount } from '../core/ai/requires-account.guard.ts';
import { Contract } from '../core/rpc/contract.decorator.ts';
import type { ContractImplementation } from '../core/rpc/contract.decorator.ts';
import { PagesService } from './pages.service.ts';
import { PageRetirementService } from './retirement/page-retirement.service.ts';

@Contract('pages')
export class PagesController implements ContractImplementation<'pages'> {
  constructor(
    private readonly pages: PagesService,
    private readonly retirement: PageRetirementService
  ) {}

  count(input: CountPagesInput) {
    return this.pages.count(input);
  }

  merges(input: ListMergesInput) {
    return this.pages.merges(input);
  }

  @RequiresAccount()
  merge(input: MergeRequest) {
    return this.pages.merge(input);
  }

  @RequiresAccount()
  generateStudyNotes(input: StudyNotesRequest) {
    return this.pages.generateStudyNotes(input);
  }

  @RequiresAccount()
  requestTransform(input: TransformRequest) {
    return this.pages.requestTransform(input);
  }

  transform(input: TransformKey) {
    return this.pages.transform(input);
  }

  cancelTransform(input: TransformKey) {
    return this.pages.cancelTransform(input);
  }

  @RequiresAccount()
  retryTransform(input: RetryTransformInput) {
    return this.pages.retryTransform(input);
  }

  updateMetadata(input: PageMetadataInput) {
    return this.pages.updateMetadata(input);
  }

  proposal(input: ProposalKey) {
    return this.pages.proposal(input);
  }

  applyProposal(input: ApplyProposalInput) {
    return this.pages.applyProposal(input);
  }

  keepProposal(input: KeepProposalInput) {
    return this.pages.keepProposal(input);
  }

  create(input: CreatePageInput) {
    return this.pages.create(input);
  }

  get(input: PageKey) {
    return this.pages.get(input);
  }

  list(input: ListPagesInput) {
    return this.pages.list(input);
  }

  version(input: VersionKey) {
    return this.pages.version(input);
  }

  versions(input: ListVersionsInput) {
    return this.pages.versions(input);
  }

  save(input: SavePageInput) {
    return this.pages.save(input);
  }

  restore(input: RestorePageInput) {
    return this.pages.restore(input);
  }

  copySource(input: SourceCopyInput) {
    return this.pages.copySource(input);
  }

  archive(input: ArchivePageInput) {
    return this.pages.archive(input);
  }

  attach(input: PageLink) {
    return this.pages.attach(input);
  }

  previewHistory(input: PageHistoryInput) {
    return this.retirement.previewHistory(input);
  }

  retireHistory(input: RetirePageHistoryInput) {
    return this.retirement.retireHistory(input);
  }

  previewDeletion(input: PageKey) {
    return this.retirement.previewDeletion(input);
  }

  delete(input: DeletePageInput) {
    return this.retirement.delete(input);
  }
}
